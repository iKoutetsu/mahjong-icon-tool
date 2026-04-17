---
name: git-push-pr
description: >-
  Automate git commit, push, and PR creation in one shot. Use when user says
  "发布PR" or "发布pr". This is the only trigger phrase for this skill.
---

# Git 提交 + 推送 + 创建 PR 自动化

## Prerequisites

- `gh` CLI installed and authenticated (`gh auth status` to verify)
- Git configured with user.name and user.email
- PATH includes Git: prepend `C:\Program Files\Git\cmd;` to `$env:PATH` if needed on Windows

## Workflow

### Step 1: Gather current state (run in parallel)

```bash
git status
git diff --stat
git log --oneline -5
```

Determine:
- Which files are changed/untracked
- Current branch name
- Whether there are staged or unstaged changes

### Step 2: Create a new branch for this update

ALWAYS create a new branch with date prefix for each submission:

```bash
git checkout -b update/MMDD-简短描述
```

Example: `update/0416-修复拖拽bug`, `update/0417-新增导出功能`

### Step 3: Stage and commit

1. Stage all relevant changes: `git add -A`
2. Write a concise Chinese commit message summarizing the changes
3. On Windows/PowerShell, write message to a temp file and use `git commit -F`:

```powershell
$msg = @"
提交标题

- 变更点1
- 变更点2
"@
$msg | Out-File -Encoding utf8 COMMIT_MSG.txt
git commit -F COMMIT_MSG.txt
Remove-Item COMMIT_MSG.txt
```

### Step 4: Push to remote

Push directly to `origin` (iKoutetsu has write access to the upstream repo):

```bash
git push -u origin HEAD
```

### Step 5: Create PR with gh CLI

```bash
gh pr create --repo <upstream-owner>/<repo> --head <fork-owner>:<branch> --base master --title "PR标题" --body "PR内容"
```

Key points:
- `--repo` targets the **upstream** repository (e.g. `sunliankun123-spec/mahjong-icon-tool`)
- `--head` is the branch name (since we push directly to upstream, no fork prefix needed)
- `--base` defaults to `master` unless user specifies otherwise
- Title and body should be in Chinese, summarizing all changes on the branch
- Use `git log <base>..HEAD` to collect all commits for the PR body

For the PR body, use this structure:

```markdown
## Summary
- 变更点1
- 变更点2
- 变更点3
```

After PR is created, merge it immediately:

```bash
gh pr merge <pr-number> --repo <upstream-owner>/<repo> --merge
```

### Step 6: Report result

Print the PR URL and confirm merge status. Then switch local branch back to master and pull latest:

```bash
git checkout master
git pull origin master
```

## Error Handling

- If `gh auth status` fails → run `gh auth login` and guide user through browser auth
- If push fails with 403 → check remote URL and permissions, suggest fork workflow
- If PR already exists → print existing PR URL with `gh pr list --head <branch>`
- On PowerShell, avoid bash-style heredocs (`<<EOF`); use temp file approach for commit messages
