"""Optional independent token count for the generated handoff fixture.

Run with Python and tiktoken installed. The first use may download the
tokenizer vocabulary. No project or conversation data is sent to a model.
"""
import json
from pathlib import Path
import subprocess
import sys

import tiktoken


def main():
    fixture = Path(__file__).with_name("handoff.mjs")
    raw = subprocess.check_output(["node", str(fixture), "--texts", *sys.argv[1:]])
    enc = tiktoken.get_encoding("o200k_base")
    result = {}
    for host, parts in json.loads(raw).items():
        tokens = {key: len(enc.encode_ordinary(text)) for key, text in parts.items()}
        tokens["new_window"] = tokens["anchor"] + tokens["replay"]
        tokens["transition"] = tokens["brief"] + tokens["new_window"]
        tokens["added"] = tokens["start"] + tokens["pulls"] + tokens["transition"]
        tokens["net_with_one_log"] = tokens["added"] + tokens["shown"] - tokens["raw"]
        result[host] = tokens
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
