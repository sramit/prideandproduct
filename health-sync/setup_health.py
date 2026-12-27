"""One-time setup: sign in to Google, preview the page, then switch on hourly updates.

    python setup_health.py path\\to\\client_secret.json

Nothing is published until you type "publish". Tokens go straight from here to
encrypted GitHub secrets and are never written to disk or printed.
"""
import base64, hashlib, http.server, importlib, json, secrets, subprocess, sys, threading, urllib.parse, webbrowser
from datetime import datetime
from pathlib import Path

import advice, fetch_health
from fetch_health import SCOPES, TOKEN_URL, TZ, post_form

PORT = 8765
REDIRECT = f"http://localhost:{PORT}/"
REPO = "sramit/prideandproduct"
SITE = Path(__file__).resolve().parent.parent


class Handler(http.server.SimpleHTTPRequestHandler):
    state, result, data, got = None, {}, None, threading.Event()

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(SITE), **k)

    def log_message(self, *a):
        pass

    def send_body(self, kind, body):
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        if url.path == "/" and ("code" in q or "error" in q):
            if not secrets.compare_digest(q.get("state", ""), Handler.state):
                return self.send_error(400)
            Handler.result = q
            Handler.got.set()
            return self.send_body("text/html; charset=utf-8",
                                  b"<p>Done. Go back to the terminal; the preview opens next.</p>")
        if url.path == "/health.json" and Handler.data:
            return self.send_body("application/json", Handler.data)
        super().do_GET()


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    raw = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    client = raw.get("web") or raw.get("installed")
    if not client:
        raise SystemExit("That isn't an OAuth client file from Google Cloud.")
    if "web" in raw and REDIRECT not in client.get("redirect_uris", []):
        raise SystemExit(f"Add {REDIRECT} as an authorised redirect URI, then download the file again.")

    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    Handler.state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": client["client_id"], "redirect_uri": REDIRECT, "response_type": "code",
        "scope": " ".join(SCOPES), "access_type": "offline", "prompt": "consent",
        "state": Handler.state, "code_challenge": challenge, "code_challenge_method": "S256"})
    print("Opening Google sign-in. Use the account your Fitbit Air syncs to.\nIf no browser opens, visit:\n" + url)
    webbrowser.open(url)
    if not Handler.got.wait(600):
        raise SystemExit("No sign-in within 10 minutes. Run this again.")
    if "code" not in Handler.result:
        raise SystemExit(f"Google said: {Handler.result.get('error')}")
    tok = post_form(TOKEN_URL, {"client_id": client["client_id"], "client_secret": client["client_secret"],
                                "code": Handler.result["code"], "redirect_uri": REDIRECT,
                                "grant_type": "authorization_code", "code_verifier": verifier})
    if "refresh_token" not in tok:
        raise SystemExit("Google sent no refresh token. Run this again.")
    if tok.get("refresh_token_expires_in"):
        print(f"\nWarning: this sign-in lasts only {tok['refresh_token_expires_in'] / 86400:.0f} days. In Google "
              "Cloud, open Audience, press 'Publish app', then run this again.")

    print("\nReading your health data...")
    def read():
        data = fetch_health.collect(tok["access_token"], datetime.now(TZ).date())
        Handler.data = json.dumps(data).encode()
        return data
    data = read()
    print(f"Got {len(data['days'])} days. Opening a preview that only this computer can see.")
    webbrowser.open(f"http://localhost:{PORT}/health/")
    print("\nPublishing makes everything on that page visible to anyone on the internet.")
    while (answer := input('Type "publish" to put it live, "again" to re-read the data, '
                           'or press Enter to stop: ').strip().lower()) != "publish":
        if answer != "again":
            raise SystemExit("Stopped. Nothing was published or saved.")
        importlib.reload(advice)
        importlib.reload(fetch_health)
        read()
        print("Updated. Refresh the preview.")

    for name, value in (("HEALTH_CLIENT_SECRET", client["client_secret"]),
                        ("HEALTH_REFRESH_TOKEN", tok["refresh_token"]),
                        ("HEALTH_CLIENT_ID", client["client_id"])):  # last: its presence enables the job
        subprocess.run(["gh", "secret", "set", name, "-R", REPO], input=value.encode(), check=True)
    subprocess.run(["gh", "workflow", "run", "health.yml", "-R", REPO], check=True)
    print("\nDone. The page fills in within a few minutes and then updates every hour.\n"
          "You can delete the downloaded client_secret file now.")


if __name__ == "__main__":
    main()
