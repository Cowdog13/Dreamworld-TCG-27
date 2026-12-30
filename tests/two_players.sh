#!/usr/bin/env bash
# Starts two copies of the game against the local server and has them sign up,
# find each other, play a whole game, then start another that one of them leaves.
# With a screenshot folder it needs a screen and shows combat at normal speed.
# Usage: GODOT=/path/to/godot tests/two_players.sh [screenshot folder]
set -uo pipefail
cd "$(dirname "$0")/.."
GODOT="${GODOT:-godot}"
id="$(date +%s)$RANDOM"
mode=(--headless); shots=()
if [ $# -gt 0 ]; then mode=(); shots=("--shots=$1"); fi

"$GODOT" --headless --path . --import >/dev/null 2>&1
play() { "$GODOT" "${mode[@]}" --path . res://tests/player.tscn -- "--name=$1$id" "--opponent=$2$id" "--role=$3" "${shots[@]}"; }
play ann ben host & a=$!
play ben ann guest & b=$!
wait $a; ra=$?
wait $b; rb=$?
[ $ra -eq 0 ] && [ $rb -eq 0 ] && echo "Two-player test passed" || { echo "Two-player test FAILED"; exit 1; }
