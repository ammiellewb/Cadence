#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPUT="$SCRIPT_DIR/../resources/cadence-helper"

echo "Building Swift helper..."
swiftc "$SCRIPT_DIR/CalendarReader.swift" -o "$OUTPUT"
echo "Built: $OUTPUT"
