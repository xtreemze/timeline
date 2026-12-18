"""Offline checks; no Docker, vault or real credentials are used."""
import json
import os
from pathlib import Path
import tempfile
import subprocess
import shutil
import unittest
from unittest.mock import patch

import prepare

class PrepareTests(unittest.TestCase):
    def config(self, path):
        return {
            "runtime_dir": str(path),
            "lan_bind_ip": "192.168.10.8",
            "auth_host": "identity.example.test",
            "app_host": "app.example.test",
            "app_origin": "https://app.example.test",
            "web_redirect_uri": "https://app.example.test/hosted/",
            "vaultwarden_url": "https://vault.example.test",
            "vault_items": {
                "postgres": "00000000-0000-4000-8000-000000000001",
                "surreal_root": "00000000-0000-4000-8000-000000000002",
                "surreal_backend": "00000000-0000-4000-8000-000000000003",
                "keycloak_bootstrap": "00000000-0000-4000-8000-000000000004",
            },
            "tls_cert": "/not-used/cert",
            "tls_key": "/not-used/key",
            "tls_ca": "/not-used/ca",
        }

    def test_realm_requires_secure_pkce_and_explicit_audience(self):
        r = prepare.realm(self.config("/tmp/lum-test-runtime"))
        c = r["clients"][0]
        self.assertEqual(r["realm"], "lum")
        self.assertFalse(r["registrationAllowed"])
        self.assertTrue(r["webAuthnPolicyPasswordlessPasskeysEnabled"])
        self.assertEqual(r["webAuthnPolicyPasswordlessRpId"], "identity.example.test")
        self.assertEqual(r["webAuthnPolicyPasswordlessUserVerificationRequirement"], "required")
        self.assertEqual(c["clientId"], "lum-web")
        self.assertEqual(c["attributes"]["pkce.code.challenge.method"], "S256")
        self.assertFalse(c["directAccessGrantsEnabled"])
        self.assertFalse(c["implicitFlowEnabled"])
        self.assertEqual(c["redirectUris"], ["https://app.example.test/hosted/"])
        config = c["protocolMappers"][0]["config"]
        self.assertEqual(config["included.custom.audience"], "lum-api")
        self.assertEqual(config["id.token.claim"], "false")
        self.assertEqual(config["access.token.claim"], "true")

    def test_reviewed_release_required_before_vault_access(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)/"release"
            root.mkdir(mode=0o700)
            with self.assertRaises(ValueError):
                prepare.require_reviewed_release(root)
            marker = root/".lum-reviewed-release"
            marker.write_text("a"*40+"\n")
            marker.chmod(0o400)
            self.assertEqual(prepare.require_reviewed_release(root), "a"*40)
            (root/".git").mkdir()
            with self.assertRaises(ValueError):
                prepare.require_reviewed_release(root)
            (root/".git").rmdir()
            marker.chmod(0o644)
            with self.assertRaises(ValueError):
                prepare.require_reviewed_release(root)
            marker.unlink()
            outside = Path(d)/"fake-marker"
            outside.write_text("a"*40+"\n")
            outside.chmod(0o400)
            marker.symlink_to(outside)
            with self.assertRaises(ValueError):
                prepare.require_reviewed_release(root)

    def test_invalid_config_rejected(self):
        for key, value in [
            ("lan_bind_ip", "0.0.0.0"),
            ("lan_bind_ip", "198.51.100.1"),
            ("auth_host", "http://identity.example.test"),
            ("auth_host", "127.0.0.1"),
            ("app_origin", "https://app.example.test/path"),
            ("web_redirect_uri", "https://app.example.test/*"),
            ("web_redirect_uri", "https://attacker.example.test/callback"),
            ("vaultwarden_url", "http://vault.example.test"),
            ("runtime_dir", str(prepare.REPO_ROOT/"secrets")),
        ]:
            with self.subTest(key=key, value=value):
                cfg = self.config("/tmp/lum-test-runtime")
                cfg[key] = value
                with self.assertRaises(ValueError):
                    prepare.validate(cfg, bootstrap=True)

    def test_secret_values_never_accept_multiline_or_dotenv_injection(self):
        for value in ["short", "x"*32+"\nKC_DB_PASSWORD=override", "x"*32+"$", "'"+"x"*35]:
            with self.subTest(value=value[:5]):
                with self.assertRaises(ValueError):
                    prepare.validate_secret(value)
        self.assertEqual(prepare.validate_secret("x"*43), "x"*43)

    def test_write_private_runtime_and_keep_secrets_out_of_compose_env(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)/"runtime"
            cfg = self.config(root)
            values = {
                "postgres": "a"*40, "surreal_root": "b"*40,
                "surreal_backend": "c"*40, "keycloak_bootstrap": "d"*40
            }
            prepare.validate(cfg, bootstrap=True)
            prepare.write_runtime(cfg, values, {
                "tls.crt": b"test-crt", "tls.key": b"test-key", "ca.crt": b"test-ca"
            })
            self.assertEqual(root.stat().st_mode & 0o777, 0o700)
            for name in ("postgres-password", "surreal.env", "keycloak.env", "backend-password", "tls.key"):
                self.assertEqual((root/name).stat().st_mode & 0o777, 0o600)
            compose = (root/"compose.env").read_text()
            for value in values.values():
                self.assertNotIn(value, compose)
            self.assertNotIn(values["surreal_root"], (root/"backend-password").read_text())
            self.assertEqual((root/"backend-user").read_text(), "lum_backend")
            self.assertEqual((root/"backend-password").read_text(), values["surreal_backend"])
            self.assertEqual(json.loads((root/"realm.json").read_text())["realm"], "lum")
            self.assertIn("KC_BOOTSTRAP_ADMIN_PASSWORD=", (root/"keycloak.env").read_text())
            # Re-materialize without bootstrap credentials after first administrator is provisioned.
            values.pop("keycloak_bootstrap")
            prepare.write_runtime(cfg, values, {
                "tls.crt": b"test-crt", "tls.key": b"test-key", "ca.crt": b"test-ca"
            })
            self.assertNotIn("KC_BOOTSTRAP_ADMIN", (root/"keycloak.env").read_text())

    @unittest.skipUnless(shutil.which("openssl"), "OpenSSL is not installed")
    def test_tls_chain_hostname_and_key_mismatch(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            def run(*args):
                subprocess.run(["openssl", *args], cwd=root, check=True,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            run("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
                "-subj", "/CN=Synthetic test CA", "-keyout", "ca.key", "-out", "ca.crt")
            run("req", "-new", "-newkey", "rsa:2048", "-nodes",
                "-subj", "/CN=identity.example.test", "-keyout", "tls.key", "-out", "tls.csr")
            (root/"ext").write_text("subjectAltName=DNS:identity.example.test,DNS:app.example.test\nextendedKeyUsage=serverAuth\n")
            run("x509", "-req", "-in", "tls.csr", "-CA", "ca.crt", "-CAkey", "ca.key",
                "-CAcreateserial", "-out", "tls.crt", "-days", "2", "-extfile", "ext")
            cfg = self.config(root/"runtime")
            cfg.update(tls_cert=str(root/"tls.crt"), tls_key=str(root/"tls.key"), tls_ca=str(root/"ca.crt"))
            self.assertEqual(set(prepare.read_tls(cfg)), {"tls.crt", "tls.key", "ca.crt"})
            for bad in [{"app_host": "wrong.example.test"}, {"tls_key": str(root/"ca.key")}]:
                with self.assertRaises(ValueError):
                    prepare.read_tls(cfg | bad)

    def test_vault_rejects_wrong_server_before_retrieval(self):
        cfg = self.config("/tmp/lum-test-runtime")
        with patch.dict(os.environ, {"BW_SESSION": "test-not-a-real-session"}):
            with patch.object(prepare, "run_bw", return_value='{"serverUrl":"https://vault.other.test","status":"unlocked"}') as mocked:
                with self.assertRaises(ValueError):
                    prepare.fetch_vault(cfg, bootstrap=True)
                self.assertEqual(mocked.call_count, 1)
