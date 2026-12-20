#!/usr/bin/env python3
"""Materialize local-only deployment credentials from an unlocked Bitwarden-compatible vault."""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import stat
import sys
import tempfile
import tomllib
from urllib.parse import urlsplit
from uuid import UUID

REPO_ROOT = Path(__file__).resolve().parents[2]
SAFE_SECRET = re.compile(r"[A-Za-z0-9_-]{32,128}")
DNS_NAME = re.compile(r"(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,62}")
SAFE_PATH = re.compile(r"/[A-Za-z0-9._/-]+")
KEY_NAMES = ("postgres", "surreal_root", "surreal_backend")
PRIVATE_NETWORKS = tuple(ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))

def https_url(value):
    if not isinstance(value, str) or re.search(r"[\s*'\x22$#]", value):
        raise ValueError("URL must not contain whitespace, wildcards, credentials or shell metacharacters")
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password or parts.fragment:
        raise ValueError("HTTPS URL with an explicit host is required")
    if not DNS_NAME.fullmatch(parts.hostname):
        raise ValueError("HTTPS host must be a DNS name")
    return parts

def validate_secret(value):
    if not SAFE_SECRET.fullmatch(value):
        raise ValueError("Vault item password must be 32–128 random ASCII letters/digits/-/_ (no dotenv expansions)")
    return value

def validate(cfg, bootstrap):
    def require(key):
        value = cfg.get(key)
        if not isinstance(value, str) or not value:
            raise ValueError(f"{key} must be provided")
        return value

    runtime = Path(require("runtime_dir"))
    if not runtime.is_absolute() or not SAFE_PATH.fullmatch(str(runtime)):
        raise ValueError("runtime_dir must be an absolute path without whitespace or shell metacharacters")
    if runtime.resolve().is_relative_to(REPO_ROOT):
        raise ValueError("runtime_dir must be outside the Lūm checkout")
    lan_ip = ipaddress.ip_address(require("lan_bind_ip"))
    if not isinstance(lan_ip, ipaddress.IPv4Address) or not any(lan_ip in n for n in PRIVATE_NETWORKS):
        raise ValueError("Bind only to a selected private IPv4 LAN address; use a VPN for remote access")
    for key in ("auth_host", "app_host"):
        name = require(key)
        if not DNS_NAME.fullmatch(name) or name != name.lower():
            raise ValueError(f"{key} must be a lowercase DNS hostname")
    if cfg["auth_host"] == cfg["app_host"]:
        raise ValueError("Use separate identity and application hostnames")
    origin = https_url(require("app_origin"))
    if cfg["app_origin"] != "https://" + cfg["app_host"] or origin.path or origin.query:
        raise ValueError("app_origin must be the exact origin without a trailing slash/path/query")
    redirect = https_url(require("web_redirect_uri"))
    if cfg["web_redirect_uri"] != cfg["app_origin"] + "/hosted/" or redirect.query:
        raise ValueError("Registered redirect URI must be app_origin plus /hosted/")
    vault = https_url(require("vaultwarden_url"))
    if vault.query or vault.path not in ("", "/"):
        raise ValueError("vaultwarden_url must be the HTTPS server origin")
    names = KEY_NAMES + (("keycloak_bootstrap",) if bootstrap else ())
    items = cfg.get("vault_items")
    if not isinstance(items, dict):
        raise ValueError("Provide vault_items with dedicated password item UUIDs")
    ids = []
    for name in names:
        try:
            item_id = UUID(items[name])
            if str(item_id) != items[name]:
                raise ValueError()
            ids.append(item_id)
        except (ValueError, KeyError, TypeError, AttributeError):
            raise ValueError(f"vault_items.{name} must be an exact item UUID") from None
    if len(set(ids)) != len(ids):
        raise ValueError("Do not reuse a Vaultwarden item for more than one service")
    for key in ("tls_cert", "tls_key", "tls_ca"):
        path = Path(require(key))
        if not path.is_absolute() or path.resolve().is_relative_to(REPO_ROOT):
            raise ValueError(f"{key} must be an absolute path outside the checkout")

def realm(cfg):
    origin = cfg["app_origin"]
    return {
        "realm": "lum",
        "displayName": "Lūm",
        "enabled": True,
        "sslRequired": "all",
        "registrationAllowed": False,
        "rememberMe": False,
        "resetPasswordAllowed": False,
        "loginWithEmailAllowed": True,
        "duplicateEmailsAllowed": False,
        "bruteForceProtected": True,
        "failureFactor": 5,
        "passwordPolicy": "length(14) and notUsername",
        "accessTokenLifespan": 300,
        "ssoSessionIdleTimeout": 1800,
        "ssoSessionMaxLifespan": 28800,
        "webAuthnPolicyPasswordlessRpEntityName": "Lūm",
        "webAuthnPolicyPasswordlessRpId": cfg["auth_host"],
        "webAuthnPolicyPasswordlessPasskeysEnabled": True,
        "webAuthnPolicyPasswordlessMediation": "conditional",
        "webAuthnPolicyPasswordlessUserVerificationRequirement": "required",
        "webAuthnPolicyPasswordlessResidentKey": "required",
        "webAuthnPolicyPasswordlessSignatureAlgorithms": ["ES256", "RS256"],
        "webAuthnPolicyPasswordlessAttestationConveyancePreference": "none",
        "clients": [{
            "clientId": "lum-web",
            "name": "Lūm web client",
            "enabled": True,
            "protocol": "openid-connect",
            "publicClient": True,
            "standardFlowEnabled": True,
            "implicitFlowEnabled": False,
            "directAccessGrantsEnabled": False,
            "serviceAccountsEnabled": False,
            "rootUrl": origin,
            "redirectUris": [cfg["web_redirect_uri"]],
            "webOrigins": [origin],
            "attributes": {
                "pkce.code.challenge.method": "S256",
                "post.logout.redirect.uris": cfg["web_redirect_uri"],
                "oauth2.device.authorization.grant.enabled": "false",
                "oidc.ciba.grant.enabled": "false",
            },
            "protocolMappers": [{
                "name": "lum-api audience (access tokens only)",
                "protocol": "openid-connect",
                "protocolMapper": "oidc-audience-mapper",
                "consentRequired": False,
                "config": {
                    "included.custom.audience": "lum-api",
                    "id.token.claim": "false",
                    "access.token.claim": "true",
                    "introspection.token.claim": "true",
                },
            }],
        }],
    }

def run_bw(*args):
    try:
        # Never pass the session on the command line and never echo stdout/stderr.
        return subprocess.run(
            ["bw", *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, timeout=30
        ).stdout.rstrip("\r\n")
    except (OSError, subprocess.SubprocessError, UnicodeError):
        raise ValueError("Bitwarden CLI failed; verify vault is unlocked and item UUIDs are authorized") from None

def fetch_vault(cfg, bootstrap):
    if not os.environ.get("BW_SESSION"):
        raise ValueError("Unlock the dedicated deployment vault in the operator shell first")
    try:
        status = json.loads(run_bw("status"))
    except json.JSONDecodeError:
        raise ValueError("Unexpected Bitwarden CLI status") from None
    if not isinstance(status, dict) or str(status.get("serverUrl", "")).rstrip("/") != cfg["vaultwarden_url"].rstrip("/") or status.get("status") != "unlocked":
        raise ValueError("Bitwarden CLI is not unlocked for the configured Vaultwarden server")
    names = KEY_NAMES + (("keycloak_bootstrap",) if bootstrap else ())
    secrets = {
        name: validate_secret(run_bw("get", "password", cfg["vault_items"][name]))
        for name in names
    }
    if len(set(secrets.values())) != len(secrets):
        raise ValueError("Use a distinct randomly generated password for each service")
    return secrets

def openssl(*args):
    try:
        return subprocess.run(
            ["openssl", *args], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            timeout=30
        ).stdout
    except (OSError, subprocess.SubprocessError):
        raise ValueError("TLS validation failed: verify certificate chain, key and DNS hostnames") from None

def read_tls(cfg):
    cert, key, ca = (cfg[f"tls_{kind}"] for kind in ("cert", "key", "ca"))
    for host in (cfg["auth_host"], cfg["app_host"]):
        result = openssl("x509", "-in", cert, "-noout", "-checkhost", host)
        # Some OpenSSL versions return success for -checkhost regardless of match.
        if b"does match certificate" not in result:
            raise ValueError("TLS certificate does not cover both configured hostnames")
    openssl("x509", "-in", cert, "-checkend", "86400", "-noout")
    openssl("verify", "-purpose", "sslserver", "-CAfile", ca, "-untrusted", cert, cert)
    if openssl("x509", "-in", cert, "-pubkey", "-noout") != openssl("pkey", "-in", key, "-passin", "pass:", "-pubout"):
        raise ValueError("TLS private key does not match server certificate")
    return {"tls.crt": Path(cert).read_bytes(), "tls.key": Path(key).read_bytes(), "ca.crt": Path(ca).read_bytes()}

def private_directory(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink() or path.stat().st_uid != os.getuid() or path.stat().st_mode & 0o077:
        raise ValueError("Runtime must be owned by this operator, not a symlink, and have mode 0700")

def atomic_write(path, data, mode=0o600):
    if isinstance(data, str):
        data = data.encode()
    fd, temp = tempfile.mkstemp(prefix=".materialize-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as file:
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        os.chmod(temp, mode)
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)

def write_runtime(cfg, secrets, tls):
    path = Path(cfg["runtime_dir"])
    private_directory(path)
    private_directory(path/"web")
    atomic_write(path/"postgres-password", secrets["postgres"])
    atomic_write(path/"backend-user", "lum_backend")
    atomic_write(path/"backend-password", secrets["surreal_backend"])
    atomic_write(path/"root-user", "root")
    atomic_write(path/"root-password", secrets["surreal_root"])
    atomic_write(path/"surreal.env", f"SURREAL_USER=root\nSURREAL_PASS={secrets['surreal_root']}\n")
    kc = f"KC_DB_PASSWORD={secrets['postgres']}\n"
    if "keycloak_bootstrap" in secrets:
        kc += f"KC_BOOTSTRAP_ADMIN_USERNAME=lum-bootstrap\nKC_BOOTSTRAP_ADMIN_PASSWORD={secrets['keycloak_bootstrap']}\n"
    atomic_write(path/"keycloak.env", kc)
    atomic_write(path/"realm.json", json.dumps(realm(cfg), ensure_ascii=False, indent=2)+"\n", 0o644)
    for name, data in tls.items():
        atomic_write(path/name, data, 0o600 if name == "tls.key" else 0o644)
    # This file contains non-secret settings only. Compose service env files and
    # secret mounts stay external and private.
    env = {
        "LUM_RUNTIME_DIR": str(path),
        "LUM_RELEASE_DIR": str(REPO_ROOT),
        "LUM_RUNTIME_UID": str(os.getuid()),
        "LUM_RUNTIME_GID": str(os.getgid()),
        "LUM_LAN_BIND_IP": cfg["lan_bind_ip"],
        "LUM_AUTH_HOST": cfg["auth_host"],
        "LUM_APP_HOST": cfg["app_host"],
        "LUM_APP_ORIGIN": cfg["app_origin"],
    }
    atomic_write(path/"compose.env", "".join(f"{key}={value}\n" for key, value in env.items()))

def require_reviewed_release(root):
    """Refuse secret materialization from the mutable agent checkout.

    This is an operator boundary, not a sandbox against the same OS user.
    The release must be staged by the trusted operator using an exact SHA.
    """
    try:
        info = root.lstat()
        marker = root/".lum-reviewed-release"
        minfo = marker.lstat()
        if (not SAFE_PATH.fullmatch(str(root)) or not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or
                info.st_mode & 0o077 or (root/".git").exists() or
                not stat.S_ISREG(minfo.st_mode) or minfo.st_uid != os.getuid() or
                stat.S_IMODE(minfo.st_mode) != 0o400 or minfo.st_size != 41):
            raise ValueError()
        commit = marker.read_text().strip()
        if not re.fullmatch(r"[a-f0-9]{40}", commit):
            raise ValueError()
        return commit
    except (OSError, ValueError, UnicodeError):
        raise ValueError("Stage exact reviewed release in private operator-owned directory before opening vault") from None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--settings", required=True, type=Path)
    parser.add_argument("--bootstrap", action="store_true", help="Include temporary initial Keycloak admin credentials")
    args = parser.parse_args()
    try:
        require_reviewed_release(REPO_ROOT)
        if args.settings.resolve().is_relative_to(REPO_ROOT):
            raise ValueError("Settings containing vault item IDs must live outside the checkout")
        with args.settings.open("rb") as file:
            cfg = tomllib.load(file)
        validate(cfg, args.bootstrap)
        tls = read_tls(cfg)
        # Validate directory before retrieving any secret. Never materialize
        # partial credentials if retrieval or validation fails.
        private_directory(Path(cfg["runtime_dir"]))
        secrets = fetch_vault(cfg, args.bootstrap)
        write_runtime(cfg, secrets, tls)
    except (ValueError, OSError):
        # Do not let a malformed TOML document, command error, or path leak
        # secret text into logs or agent context.
        print("Preparation failed. Check the reviewed operator release, local settings, private runtime/TLS paths, unlocked vault and unique generated passwords.", file=sys.stderr)
        return 1
    print("Local-only runtime materialized. Do not publish it or inspect rendered Compose configuration.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
