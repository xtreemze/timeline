"""Exercise the local release boundary on a disposable synthetic Git repo."""
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("stage-release.sh")

class StageReleaseTests(unittest.TestCase):
    def git(self, repo, *args):
        return subprocess.check_output(["git", "-C", str(repo), *args], text=True).strip()

    def invoke(self, repo, commit, dest):
        return subprocess.run(["bash", str(SCRIPT), str(repo), commit, str(dest)], capture_output=True, text=True)

    def test_exact_commit_archive_ignores_worktree_and_refuses_existing_or_in_repo_destination(self):
        with tempfile.TemporaryDirectory() as parent:
            base = Path(parent)
            repo = base / "repo"
            repo.mkdir()
            self.git(repo, "init", "-q")
            self.git(repo, "config", "user.name", "Synthetic")
            self.git(repo, "config", "user.email", "test@example.invalid")
            for name in ["hosted/server/main.mjs", "infra/local/compose.yaml", "site/hosted/package.json",
                         "src/application/schema.ts", "site/occurrence-composer-model.ts", "scripts/lib/lum-agent-proposal.mjs", "tools/agent-hosted/reader.mjs", "docs/LOCAL-STACK.md"]:
                p = repo / name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text("reviewed")
            (repo/"hosted/server/package.json").write_text('{"name":"synthetic","version":"1.0.0"}')
            (repo/"hosted/server/package-lock.json").write_text(
                '{"name":"synthetic","version":"1.0.0","lockfileVersion":3,'
                '"packages":{"":{"name":"synthetic","version":"1.0.0"}}}'
            )
            self.git(repo, "add", ".")
            self.git(repo, "commit", "-qm", "Synthetic release")
            commit = self.git(repo, "rev-parse", "HEAD")
            (repo/"hosted/server/main.mjs").write_text("unreviewed")
            (repo/"outside-secret").write_text("never packaged")
            release = base / "release"
            result = self.invoke(repo, commit, release)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((release/"hosted/server/main.mjs").read_text(), "reviewed")
            self.assertEqual((release/".lum-reviewed-release").read_text().strip(), commit)
            self.assertFalse((release/".git").exists())
            self.assertFalse((release/"outside-secret").exists())
            self.assertEqual(release.stat().st_mode & 0o777, 0o700)
            self.assertNotEqual(self.invoke(repo, commit, release).returncode, 0)
            self.assertNotEqual(self.invoke(repo, commit, repo/"dest").returncode, 0)
            self.assertNotEqual(self.invoke(repo, "HEAD", base/"unsafe").returncode, 0)
