# Scores the sorting prompt (src/lib/sort.ts) with a real model on this computer's Ollama: each message in a
# catalogue is put to the model and its answer compared with the list it is in.
#   python3 tests/tools/sort-eval.py <model> [user-asks.json | user-asks-held-out.json]
# 9 Dec 2026: qwen3.6:35b-a3b 127/128 and qwen3:8b 127/128 on user-asks.json (the word rules: 100/128).
import json, sys, time, urllib.request, re, concurrent.futures as cf
import os; ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); model = sys.argv[1]; import subprocess; P = subprocess.run(["node", "--input-type=module", "-e", "import {SORT} from \"./src/lib/sort.ts\"; process.stdout.write(SORT)"], capture_output=True, text=True, cwd=ROOT).stdout
cat = json.load(open(os.path.join(ROOT, "tests", "scenarios", sys.argv[2] if len(sys.argv) > 2 else "user-asks.json")))
def ask(t):
    body = {"model": model, "max_tokens": 400, "temperature": 0, "reasoning_effort": "none", "messages": [{"role": "system", "content": P}, {"role": "user", "content": t + "\n\n/no_think"}]}
    r = urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:11434/v1/chat/completions", json.dumps(body).encode(), {"content-type": "application/json"}), timeout=300)
    out = json.load(r)["choices"][0]["message"]["content"]
    out = re.sub(r"<think>[\s\S]*?</think>", "", out)
    m = re.search(r"\{[\s\S]*\}", out)
    try: j = json.loads(m.group(0))
    except Exception: j = {"kind": "?", "raw": out[:80]}
    return j
t0 = time.time(); wrong = []; n = 0; prompts = {}
for want in ("image", "build", "chat"):
    for t in cat[want]:
        n += 1; j = ask(t)
        if j.get("kind") != want: wrong.append((want, j.get("kind"), t[:80]))
        if want == "image" and j.get("prompt"): prompts[t] = j["prompt"]
print(f"{model}: {n-len(wrong)} of {n} right in {time.time()-t0:.0f}s ({(time.time()-t0)/n:.1f}s each)")
for w in wrong: print("  ", w)
for k, v in list(prompts.items())[:6]: print("  PROMPT", k[:50], "->", v)
