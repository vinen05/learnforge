"""Local AI and OpenAI-compatible provider adapters. Only selected endpoints receive prompts."""
from __future__ import annotations
import ipaddress, json, re, math
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse
import httpx
from pydantic import BaseModel, Field, model_validator

PRESETS = {
    "ollama": ("Ollama", "http://127.0.0.1:11434"),
    "freellm": ("FreeLLMAPI", "http://127.0.0.1:31415/v1"),
    "openai": ("OpenAI", "https://api.openai.com/v1"),
    "openrouter": ("OpenRouter", "https://openrouter.ai/api/v1"),
    "compatible": ("OpenAI-compatible", "http://127.0.0.1:8080/v1"),
}
DEFAULT = {"id":"ollama","name":"Ollama (local)","kind":"ollama","base_url":PRESETS["ollama"][1],"api_key":"","remote":False}

def local_host(host):
    if host == "localhost": return True
    try:
        ip = ipaddress.ip_address(host)
        # Exclude link-local/metadata addresses and unspecified/multicast destinations.
        return ip.is_loopback or (ip.version==4 and any(ip in ipaddress.ip_network(n) for n in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"))) or (ip.version==6 and ip in ipaddress.ip_network("fc00::/7"))
    except ValueError: return False

class ProviderInput(BaseModel):
    name: str = Field(min_length=2,max_length=80)
    kind: str
    base_url: str = Field(min_length=8,max_length=500)
    api_key: str | None = None
    clear_key: bool = False

    @model_validator(mode="after")
    def check_endpoint(self):
        self.name=self.name.strip()
        self.base_url=self.base_url.strip().rstrip("/")
        if len(self.name)<2 or self.kind not in PRESETS: raise ValueError("Choose a valid provider type and name.")
        try:
            u=urlparse(self.base_url)
            valid=u.scheme in ("http","https") and u.hostname and not (u.username or u.password or u.query or u.fragment) and not re.search(r"[\s\\]",self.base_url) and (u.port is None or 0<u.port<=65535)
        except ValueError: valid=False
        if not valid: raise ValueError("Use an HTTP(S) base URL without credentials, query or fragment.")
        local=local_host(u.hostname)
        if u.scheme=="http" and not local: raise ValueError("Use HTTPS for external providers; HTTP is only allowed on localhost or private LAN IPs.")
        if self.kind=="ollama" and not local: raise ValueError("Native Ollama profiles must point to localhost or a private LAN IP.")
        if self.kind=="ollama" and u.path not in ("","/"): raise ValueError("Native Ollama base URL should not include /v1 or /api.")
        if self.kind!="ollama" and (not u.path or u.path=="/") and self.kind!="compatible": self.base_url+="/api/v1" if self.kind=="openrouter" else "/v1"
        if self.api_key and (len(self.api_key)>4096 or not self.api_key.isascii() or re.search(r"[\x00-\x20\x7f]",self.api_key)): raise ValueError("Invalid API key.")
        return self

def public(p):
    return {k:v for k,v in p.items() if k!="api_key"} | {"has_key":bool(p.get("api_key")), "builtin":p["id"]=="ollama"}

def headers(p):
    return {"Authorization":"Bearer "+p["api_key"]} if p.get("api_key") else {}

class ProviderFailure(RuntimeError):
    """Classified, sanitized inference failure. Permanent failures still allow fallback."""
    def __init__(self,message,retryable=False,retry_after=0):
        super().__init__(message)
        self.retryable=retryable
        self.retry_after=max(0,retry_after)

def retry_after_seconds(response):
    raw=response.headers.get("Retry-After","")
    try:
        seconds=float(raw)
        return max(0,seconds) if math.isfinite(seconds) else 0
    except ValueError:
        try: return max(0,(parsedate_to_datetime(raw)-datetime.now(timezone.utc)).total_seconds())
        except (TypeError,ValueError,OverflowError): return 0

def classify_failure(exc,p):
    if isinstance(exc,httpx.HTTPStatusError):
        code=exc.response.status_code
        delay=retry_after_seconds(exc.response)
        # Certain gateways return 403 for exhausted quotas. Only classify it
        # as temporary when the response actually signals a retry/rate limit.
        quota403=code==403 and (delay>0 or bool(re.search(r"rate[ _-]?limit|quota[ _-]?(exceed|exhaust)|too many requests",exc.response.text[:4000],re.I)))
        message=f"{p['name']} reports a temporary quota or rate limit (403)." if quota403 else error_message(exc,p)
        return ProviderFailure(message,code in (408,409,425,429) or 500<=code<=599 or quota403,delay)
    return ProviderFailure(error_message(exc,p),isinstance(exc,(httpx.TimeoutException,httpx.NetworkError,httpx.RemoteProtocolError)))

def error_message(exc,p):
    name=p["name"]
    if isinstance(exc,httpx.HTTPStatusError):
        code=exc.response.status_code
        if code in (401,403): return f"{name} rejected the request ({code}). Check its API key and model access."
        if code==429: return f"{name} is rate limited or has exhausted its quota (429)."
        if code==404: return f"{name} could not find that endpoint or model (404). Check the base URL and model ID."
        if code==402: return f"{name} requires available credits or billing (402). Choose a free/local model or check your account."
        return f"{name} returned HTTP {code}. Check provider availability, model capabilities and endpoint."
    if isinstance(exc,httpx.TimeoutException): return f"{name} timed out. Try a faster model or resume."
    if isinstance(exc,httpx.RequestError): return f"{name} is unreachable. Check the server, base URL and connection."
    return f"{name} returned an unexpected response. Check endpoint and model compatibility."

def models(p):
    try:
        with httpx.Client(timeout=8,trust_env=False,follow_redirects=False) as client:
            r=client.get(p["base_url"]+("/api/tags" if p["kind"]=="ollama" else "/models"),headers=headers(p))
            r.raise_for_status()
            data=r.json()
            if p["kind"]=="ollama":
                names=[x["name"] for x in data["models"] if "cloud" not in x["name"].lower() and not x.get("remote_model") and not x.get("remote_host")]
            else: names=[x["id"] for x in data["data"] if isinstance(x.get("id"),str)]
        return {"connected":True,"models":sorted(set(names)),"message":"Model list retrieved. Select or enter a model ID."}
    except (httpx.HTTPError,ValueError,KeyError,TypeError,AttributeError) as exc:
        return {"connected":False,"models":[],"message":error_message(exc,p)+" You can enter a model ID manually if listing is unavailable."}

def parse_content(text,schema):
    # Some compatible models wrap JSON in a fenced block or prepend reasoning.
    if isinstance(text,list):
        text="".join(v.get("text","") for v in text if isinstance(v,dict) and isinstance(v.get("text"),str))
    if not isinstance(text,str): raise ValueError("Missing text response")
    text=re.sub(r"<think>[\s\S]*?</think>","",text).strip()
    try: return schema.model_validate_json(text).model_dump()
    except ValueError: pass
    # Search for a single valid schema-shaped JSON object, not arbitrary text.
    decoder=json.JSONDecoder()
    for match in re.finditer(r"\{",text):
        try:
            obj,_=decoder.raw_decode(text[match.start():])
            return schema.model_validate(obj).model_dump()
        except ValueError: continue
    raise ValueError("Response does not match the lesson schema.")

def generate(p,model,system,user,schema):
    url=p["base_url"]+("/api/chat" if p["kind"]=="ollama" else "/chat/completions")
    native=p["kind"]=="ollama"
    schema_json=schema.model_json_schema()
    if not native: system += "\nJSON schema (output an object matching it exactly):\n"+json.dumps(schema_json)
    structured=True
    with httpx.Client(timeout=httpx.Timeout(900 if native else 180,connect=10),trust_env=False,follow_redirects=False) as client:
        for attempt in range(2):
            payload={"model":model,"stream":False,"messages":[{"role":"system","content":system},{"role":"user","content":user+("\nYour prior output was invalid. Return one complete JSON object following the schema." if attempt else "")}]}
            if native: payload|={"think":False,"format":schema_json,"options":{"temperature":0.2,"num_ctx":16384,"num_predict":6500}}
            elif structured: payload["response_format"]={"type":"json_object"}
            try:
                response=client.post(url,headers=headers(p),json=payload)
                if not native and structured and response.status_code in (400,422):
                    # Retry without JSON-mode flag for endpoints/models that do not support it.
                    detail=response.text.lower()
                    if "response_format" in detail or "json_object" in detail or "json mode" in detail or "structured output" in detail:
                        structured=False;payload.pop("response_format")
                        response=client.post(url,headers=headers(p),json=payload)
                response.raise_for_status()
            except httpx.HTTPError as exc:
                raise classify_failure(exc,p) from None
            try:
                data=response.json()
                content=data["message"]["content"] if native else data["choices"][0]["message"]["content"]
                return parse_content(content,schema)
            except (ValueError,KeyError,IndexError,TypeError): continue
    raise ProviderFailure(f"{p['name']} returned invalid lesson JSON twice. A stronger instruction model may be needed.")
