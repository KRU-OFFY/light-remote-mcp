"""Exercise the actual CI range shell block against disposable Git histories."""
import os
import pathlib
import subprocess
import tempfile
import unittest

WORKFLOW = pathlib.Path(__file__).resolve().parents[2] / '.github/workflows/ci.yml'


def gate_script():
    step = WORKFLOW.read_text().split('name: Enforce checkpoint + handoff + docs in each new commit', 1)[1]
    block = step.split('run: |\n', 1)[1]
    lines = []
    for line in block.splitlines():
        if line.strip() and not line.startswith('          '):
            break
        lines.append(line[10:] if line.startswith('          ') else '')
    return '\n'.join(lines)


class CommitRangeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.git('init', '-q')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('config', 'user.name', 'CI fixture')
        self.commit('base')
        self.base = self.git('rev-parse', 'HEAD')
        self.git('checkout', '-qb', 'feature')
        self.commit('first')
        self.commit('second')
        self.head = self.git('rev-parse', 'HEAD')
        self.git('checkout', '-qb', 'merge-fixture', self.base)
        self.git('merge', '--no-ff', '-qm', 'Synthetic PR merge', 'feature')
        self.merge = self.git('rev-parse', 'HEAD')
        gate = self.root / 'deploy/unified/commit-sync-gate.mjs'
        gate.parent.mkdir(parents=True)
        gate.write_text("import {execFileSync} from 'node:child_process';\n"
                        "const [mode,base,head]=process.argv.slice(2);\n"
                        "if(mode!=='--range')process.exit(1);\n"
                        "console.log(execFileSync('git',['rev-list','--reverse',base+'..'+head],{encoding:'utf8'}).trim());\n")

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.root, text=True, stderr=subprocess.DEVNULL).strip()

    def commit(self, name):
        (self.root / name).write_text(name)
        self.git('add', name)
        self.git('commit', '-qm', name)

    def run_gate(self, event='pull_request', base=None, head=None, before=''):
        env = dict(os.environ, EVENT=event, PR_BASE=self.base if base is None else base,
                   PR_HEAD=self.head if head is None else head, BEFORE=before)
        return subprocess.run(['bash', '-c', gate_script()], cwd=self.root, env=env,
                              capture_output=True, text=True)

    def test_pr_checks_all_feature_commits_but_not_synthetic_merge(self):
        result = self.run_gate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), self.git('rev-list', '--reverse', self.base+'..'+self.head).splitlines())
        self.assertNotIn(self.merge, result.stdout)

    def test_pr_rejects_missing_head(self):
        self.assertNotEqual(self.run_gate(head='').returncode, 0)

    def test_pr_rejects_mismatched_parent(self):
        self.assertNotEqual(self.run_gate(head=self.base).returncode, 0)
        self.assertNotEqual(self.run_gate(base=self.head).returncode, 0)

    def test_pr_rejects_non_merge_checkout(self):
        self.git('checkout', '--detach', self.head)
        self.assertNotEqual(self.run_gate().returncode, 0)

    def test_push_still_checks_actual_head(self):
        self.git('checkout', '--detach', self.head)
        result = self.run_gate(event='push', base='', head='', before=self.base)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines(), self.git('rev-list', '--reverse', self.base+'..'+self.head).splitlines())

    def test_manual_dispatch_retains_existing_parent_fallback(self):
        self.git('checkout', '--detach', self.head)
        result = self.run_gate(event='workflow_dispatch', base='', head='')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), self.head)


if __name__ == '__main__':
    unittest.main()
