#!/usr/bin/env python3
"""Verify local HTTPS, OIDC discovery and anonymous-denial without credentials."""
import argparse
import json
from pathlib import Path
import ssl
import sys
import tomllib
import urllib.error
import urllib.request

from prepare import validate

def fetch(url, context, expected_status=200):
    try:
        with urllib.request.urlopen(url, context=context, timeout=10) as response:
            if response.status != expected_status:
                raise ValueError(f"Unexpected status for {url}")
            return response.read(1024 * 1024)
    except urllib.error.HTTPError as error:
        if error.code == expected_status:
            return b""
        raise ValueError(f"Unexpected HTTP {error.code} for {url}") from None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--settings", type=Path, required=True)
    parser.add_argument("--hosted", action="store_true", help="Also test hosted client and private API")
    args = parser.parse_args()
    try:
        with args.settings.open("rb") as file:
            cfg = tomllib.load(file)
        validate(cfg, bootstrap=False)
        context = ssl.create_default_context(cafile=str(Path(cfg["runtime_dir"])/"ca.crt"))
        issuer = "https://" + cfg["auth_host"] + "/realms/lum"
        discovery = json.loads(fetch(issuer+"/.well-known/openid-configuration", context))
        if (discovery["issuer"] != issuer or
                "S256" not in discovery.get("code_challenge_methods_supported", [])):
            raise ValueError("OIDC issuer or PKCE capability mismatch")
        if args.hosted:
            app = cfg["app_origin"]
            fetch(app+"/hosted/", context)
            fetch(app+"/hosted/config.json", context)
            fetch(app+"/v1/projects/synthetic-project/snapshot", context, expected_status=401)
    except (ValueError, KeyError, OSError, urllib.error.URLError):
        # No response body or tokens in diagnostic logs.
        print("Smoke failed. Verify DNS, trust chain, Keycloak readiness, OIDC issuer and hosted API anonymous denial.", file=sys.stderr)
        return 1
    print("Local HTTPS/OIDC checks passed"+("; hosted client and anonymous API denial passed." if args.hosted else "."))
    return 0

if __name__ == "__main__":
    sys.exit(main())
