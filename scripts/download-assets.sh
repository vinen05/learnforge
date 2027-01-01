#!/bin/bash
# Download open-source fonts and icons for LearnForge
# Run this script after cloning the repository

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
FONTS_DIR="$PROJECT_DIR/static/fonts"
ICONS_DIR="$PROJECT_DIR/static/icons"

echo "Downloading fonts..."

# Create directories
mkdir -p "$FONTS_DIR"
mkdir -p "$ICONS_DIR"

# Download Inter (variable font - best performance)
curl -sL "https://github.com/rubrixer/Inter/releases/download/v4.0-inter/Inter-VariableFont_slnt.woff2" -o "$FONTS_DIR/Inter-VariableFont_slnt.woff2"
curl -sL "https://github.com/rubrixer/Inter/releases/download/v4.0-inter/Inter-VariableFont_ital.woff2" -o "$FONTS_DIR/Inter-VariableFont_ital.woff2"

# Download JetBrains Mono (variable font)
curl -sL "https://github.com/jetbrains/jetbrains-mono/releases/download/download2023-11-16/JetBrainsMono-VariableFont_slnt.woff2" -o "$FONTS_DIR/JetBrainsMono-VariableFont_slnt.woff2"
curl -sL "https://github.com/jetbrains/jetbrains-mono/releases/download/download2023-11-16/JetBrainsMono-VariableFont_ital.woff2" -o "$FONTS_DIR/JetBrainsMono-VariableFont_ital.woff2"

echo "Downloading icons..."

# Tabler Icons sprite (download full sprite)
curl -sL "https://raw.githubusercontent.com/tabler/tabler-icons/master/icons/tabler-sprite.svg" -o "$ICONS_DIR/tabler-sprite.svg"

echo "✓ Assets downloaded successfully!"
echo ""
echo "Font files in: $FONTS_DIR"
echo "Icon sprite in: $ICONS_DIR"