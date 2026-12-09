#!/bin/bash
# Mit CorridorKey 2.0 freigestellte Kampfbilder ins Spiel übernehmen (Übergang und Kürzung laut meta.json werden
# mitgebaut), siehe corridorkey_einbau.py:
#   tools/ritter/corridorkey_einbau.sh <png-ordner> <spielordner>
exec uv run -q "$(dirname "$0")/corridorkey_einbau.py" "$@"
