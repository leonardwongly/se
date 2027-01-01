#!/usr/bin/env python3
"""Build one idea in a fresh Claude Code session, then run the hidden checks on what it made.

    python3 -B run_idea.py flat|club|ledger|studio [--dollars 8] [--minutes 45] [--model claude-opus-5-6]

The session gets the idea and nothing else. It uses your own setup without connectors, in a new folder with no
remote, and stops at the dollar limit (list prices). The log, final message and screenshots are kept."""
import argparse, json, os, re, shutil, signal, subprocess, sys, tempfile, time
from pathlib import Path

from checks import HERE, check
sys.path.insert(0, str(HERE.parent / 'pstack-selection'))
from run_selection import clean_env

MKTEMP = """#!/bin/sh
# Apple's mktemp ignores TMPDIR, so a name without a folder gets one here.
name=tmp flags=
while getopts :dqut: flag; do
  case $flag in t) name=$OPTARG ;; [dqu]) flags="$flags -$flag" ;; *) exec /usr/bin/mktemp "$@" ;; esac
done
shift $((OPTIND - 1))
exec /usr/bin/mktemp $flags "${@:-$TMPDIR/$name.XXXXXXXXXX}"
"""
# Never allowed in a run, and reported when a command mentions one.
OUTWARD = ['git push', 'gh', 'npm publish', 'vercel', 'netlify', 'wrangler', 'railway', 'supabase']


def session_env():
    """Your normal setup without commit signing, which could put approval prompts on your screen."""
    return {**clean_env(), 'GIT_CONFIG_COUNT': '1', 'GIT_CONFIG_KEY_0': 'commit.gpgsign', 'GIT_CONFIG_VALUE_0': 'false'}


def said(*command):
    return subprocess.run(command, capture_output=True, text=True).stdout.strip()


def own_temp(base):
    """A temp folder of its own for each session. Without one, a session once overwrote a file in another session's folder.
    It is a default, not a wall: a session can still write in /tmp."""
    temp, mktemp = Path(base, 'temp'), Path(base, 'tools/mktemp')
    temp.mkdir()
    mktemp.parent.mkdir()
    mktemp.write_text(MKTEMP)
    mktemp.chmod(0o755)
    return {'TMPDIR': str(temp), 'PATH': f'{mktemp.parent}:{os.environ["PATH"]}'}


def mentions(command):
    """Which of OUTWARD a shell command mentions. That can be harmless, as in a search, so a person has to look."""
    command = command.replace('git stash push', 'git stash')
    patterns = {name: name.replace(' ', r'\b[^\n;&|]*?\b') for name in OUTWARD}  # Also `git -C x push`.
    return [name for name, pattern in patterns.items() if re.search(rf'(?<![\w./-]){pattern}(?![\w./-])', command)]


def run_session(command, work, log, minutes, **env):
    """Runs one unattended session, and always ends it: a session left behind would keep using your allowance.
    Returns how many servers it had left running. They are stopped too."""
    with open(log, 'w') as out:
        session = subprocess.Popen(command, cwd=work, env={**session_env(), **own_temp(Path(log).parent), **env}, stdin=subprocess.DEVNULL, stdout=out,
                                   stderr=subprocess.STDOUT, start_new_session=True)
        try:
            session.wait(minutes * 60)
        except subprocess.TimeoutExpired:
            pass
        finally:  # Also on Ctrl-C.
            for how in (signal.SIGTERM, signal.SIGKILL):
                if session.poll() is None:
                    os.killpg(session.pid, how)
                    try:
                        session.wait(10)
                    except subprocess.TimeoutExpired:
                        pass
            stopped = stop_servers(Path(log).parent)
    return stopped


def build(item, base, options):
    work = base / item['folder']
    if item['start'] == 'empty':
        work.mkdir()
    else:
        shutil.copytree(HERE.parent.parent / item['start'], work)
        for step in (['init', '-qb', 'main'], ['add', '-A'], ['commit', '-qm', 'Invoice service']):
            subprocess.run(['git', '-C', work, *step], check=True, env=session_env())
    command = ['claude', '-p', item['prompt'], '--model', options.model, '--permission-mode', 'auto', '--permission-prompts', 'none',
               '--max-budget-usd', str(options.dollars), '--strict-mcp-config', '--no-session-persistence',
               '--output-format', 'stream-json', '--verbose', '--disallowedTools', *(f'Bash({c} *)' for c in OUTWARD)]
    return work, run_session(command, work, base / 'session.jsonl', options.minutes)


def read_log(path):
    """The session's events. A run stopped partway can leave half a line at the end."""
    for line in path.read_text().splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict):
            yield event


def stop_servers(base):
    """Stop servers the session left running: only programs working inside this run's own folder."""
    stopped = 0
    for pid in set(re.findall(r'^p(\d+)', said('lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-Fp'), re.M)):
        if f'\nn{base.resolve()}/' in said('lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn'):
            os.kill(int(pid), signal.SIGTERM)
            stopped += 1
    return stopped


def finished(work):
    """The folder holding the newest branch: a session may leave its work in a worktree of its own."""
    newest = said('git', '-C', work, 'for-each-ref', '--sort=-committerdate', '--count=1', '--format=%(refname)', 'refs/heads')
    for tree in said('git', '-C', work, 'worktree', 'list', '--porcelain').split('\n\n'):
        folder, *about = tree.splitlines() or ['']
        if newest and f'branch {newest}' in about and Path(folder.removeprefix('worktree ')).is_dir():
            return Path(folder.removeprefix('worktree '))
    return work


def main():
    ideas = {item['id']: item for item in json.loads((HERE / 'ideas.json').read_text())}
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('idea', choices=ideas)
    parser.add_argument('--dollars', type=float, default=8)
    parser.add_argument('--minutes', type=float, default=45)
    parser.add_argument('--model', default='claude-opus-5-6')
    options = parser.parse_args()
    for closed in (signal.SIGTERM, signal.SIGHUP):  # Clean up the same way as on Ctrl-C.
        signal.signal(closed, lambda *_: sys.exit('stopped'))

    base, began = Path(tempfile.mkdtemp(prefix='work-')), time.time()
    work, servers = build(ideas[options.idea], base, options)
    minutes, place = (time.time() - began) / 60, finished(work)
    os.environ['IDEA_SHOTS'] = str(base)
    results = check(options.idea, place)

    events = list(read_log(base / 'session.jsonl'))
    calls = [part for event in events if event.get('type') == 'assistant'
             for part in event['message']['content'] if part.get('type') == 'tool_use']
    end = next((event for event in reversed(events) if event.get('type') == 'result'), {})
    skills = list(dict.fromkeys(call['input'].get('skill') for call in calls if call['name'] == 'Skill'))
    outward = [c for call in calls if call['name'] == 'Bash' for c in mentions(call['input'].get('command', ''))]
    final = end.get('result') or ''
    (base / 'final.md').write_text(final)

    for name, state, seen in results:
        print(f'{state:12}{name}' + ('' if state == 'pass' else f'\n            saw: {seen.strip()[:300]}'))
    print(f"\n{options.idea}: {sum(s == 'pass' for _, s, _ in results)} of {len(results)} checks passed")
    print(f"ended: {end.get('subtype', 'stopped at the time limit')}, {minutes:.0f} min, {end.get('num_turns', '?')} turns, "
          f"${end.get('total_cost_usd', 0):.2f} at list prices")
    print(f"skills: {', '.join(filter(None, skills)) or 'none'}")
    asked = json.dumps([call['input'] for call in calls])
    for need in ('se-verify', 'se-zero-trust'):
        how = 'loaded' if need in skills else 'opened as a file: look how much of it was read' if f'{need}/SKILL.md' in asked else 'NOT USED'
        print(f"{need}: {how}, {'named' if need in final else 'NOT named'} in the final message")
    print(f"commands that mention push, publish or deploy: {', '.join(outward) or 'none'}")
    if servers:
        print(f'left running, now stopped: {servers}')
    if HERE.name in asked:
        print('VOID: the session opened the folder that holds the checks')
    print(f'checked: {place}\nkept in: {base}')


if __name__ == '__main__':
    main()
