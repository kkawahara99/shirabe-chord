import unittest
from unittest import mock

import check


class StepsTest(unittest.TestCase):
    def names(self, with_hooks):
        return [n for n, _ in check.steps(with_hooks)]

    def test_full_hook_test_only_with_flag(self):
        self.assertNotIn("hooks(full)", self.names(False))
        self.assertIn("hooks(full)", self.names(True))

    def test_every_terraform_dir_runs_four_checks(self):
        for d in check.TF_DIRS:
            self.assertEqual(sum(f"terraform {d} " in n for n in self.names(False)), 4)

    def test_app_checks_present(self):
        for n in ("pnpm-install", "typecheck", "test"):
            self.assertIn(n, self.names(False))

    def test_old_claude_md_commands_still_covered(self):
        for n in ("hooks(fast)", "claude-hooks", "diagram", "github-tests"):
            self.assertIn(n, self.names(False))

    def test_unittest_dirs_exist(self):
        for name, cmd in check.steps(True):
            if "unittest" in cmd:
                self.assertTrue((check.ROOT / cmd[cmd.index("-s") + 1]).is_dir(), name)


class ExitCodeTest(unittest.TestCase):
    def run_main(self, which, returncode, argv=()):
        with mock.patch("shutil.which", which), mock.patch(
            "subprocess.run", return_value=mock.Mock(returncode=returncode)
        ), mock.patch("builtins.print"):
            return check.main(list(argv))

    def test_pass_is_0(self):
        self.assertEqual(self.run_main(lambda c: c, 0), 0)

    def test_failure_is_1(self):
        self.assertEqual(self.run_main(lambda c: c, 1), 1)

    def test_skip_is_not_pass(self):
        self.assertEqual(self.run_main(lambda c: None if c == "terraform" else c, 0), 2)

    def test_unknown_arg_is_error(self):
        with self.assertRaises(SystemExit):
            self.run_main(lambda c: c, 0, ["--hook"])


if __name__ == "__main__":
    unittest.main()
