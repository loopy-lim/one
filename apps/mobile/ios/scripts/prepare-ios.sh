#!/bin/sh
set -eu

IOS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$IOS_DIR"

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "xcodegen is required to generate One.xcodeproj from ios/project.yml" >&2
  exit 1
fi

if ! command -v pod >/dev/null 2>&1; then
  echo "CocoaPods (pod) is required to generate One.xcworkspace" >&2
  exit 1
fi

xcodegen generate
pod install
