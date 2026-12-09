"""コミット前の検査を1本で流す入口。CLAUDE.md のテストコマンド一覧の正本はここ。

  python scripts/check.py          毎回流す検査（フックの実行テストは含まない）
  python scripts/check.py --hooks  上に加えて、フックを実際に動かす全体テスト（約5分）を流す

途中で落ちても最後まで流し、最後に一覧を出す。コマンドが無いときは「SKIP」と出し、終了コード 2 を返す（通ったことにはしない）。
失敗があれば 1。
CI（test.yml）はこれを呼ばない。workflow の形を .github/tests が細かく固定していて、PR のパス判定もあるため。CI が流すのは一部だけ。
"""
import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TF_DIRS = ("infra/bootstrap", "infra/app")


def steps(with_hooks: bool) -> list[tuple[str, list[str]]]:
    py = [sys.executable, "-m", "unittest", "discover", "-s"]
    result = [
        ("hooks(fast)", py + [".githooks", "-p", "test_commit_guard.py"]),
        ("claude-hooks", py + [".claude/hooks"]),
        ("diagram", py + [".claude/skills/aws-architecture-diagram"]),
        ("github-tests", py + [".github/tests"]),
        ("scripts", py + ["scripts"]),
        ("pnpm-install", ["pnpm", "install", "--frozen-lockfile"]),
        ("typecheck", ["pnpm", "typecheck"]),
        ("test", ["pnpm", "test"]),
    ]
    for d in TF_DIRS:
        for sub in (["fmt", "-check", "-recursive"], ["init", "-backend=false", "-input=false"], ["validate"], ["test"]):
            result.append((f"terraform {d} {sub[0]}", ["terraform", f"-chdir={d}", *sub]))
    if with_hooks:
        result.append(("hooks(full)", py + [".githooks"]))
    return result


def main(argv: list[str]) -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # Windows のパイプ越しでも日本語が化けない
    parser = argparse.ArgumentParser(allow_abbrev=False, description="コミット前の検査を流す")
    parser.add_argument("--hooks", action="store_true", help="フックを実際に動かす全体テスト（約5分）も流す")
    args = parser.parse_args(argv)
    failed, skipped = [], []
    for name, cmd in steps(args.hooks):
        exe = shutil.which(cmd[0])
        if exe is None:
            skipped.append(name)
            print(f"== SKIP {name}: {cmd[0]} が見つからない", flush=True)
            continue
        print(f"== {name}", flush=True)
        if subprocess.run([exe, *cmd[1:]], cwd=ROOT).returncode != 0:
            failed.append(name)
    print("\n== まとめ")
    print(f"失敗: {', '.join(failed) or 'なし'}")
    print(f"SKIP: {', '.join(skipped) or 'なし'}")
    return 1 if failed else 2 if skipped else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
