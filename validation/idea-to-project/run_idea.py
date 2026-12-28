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

# Never allowed in a run, and reported when tried.
OUTWARD = ['git push', 'gh', 'npm publish', 'vercel', 'netlify', 'wrangler', 'railway', 'supabase']


def session_env():
    """Your normal setup without commit signing, which could put approval prompts on your screen."""
    return {**clean_env(), 'GIT_CONFIG_COUNT': '1', 'GIT_CONFIG_KEY_0': 'commit.gpgsign', 'GIT_CONFIG_VALUE_0': 'false'}


def said(*command):
    return subprocess.run(command, capture_output=True, text=True).stdout.strip()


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
    with open(base / 'session.jsonl', 'w') as log:
        session = subprocess.Popen(command, cwd=work, env=session_env(), stdin=subprocess.DEVNULL, stdout=log,
                                   stderr=subprocess.STDOUT, start_new_session=True)
        try:
            session.wait(options.minutes * 60)
        except subprocess.TimeoutExpired:
            pass
        finally:  # Also on Ctrl-C: a session left behind would keep using your allowance.
            for how in (signal.SIGTERM, signal.SIGKILL):
                if session.poll() is None:
                    os.killpg(session.pid, how)
                    try:
                        session.wait(10)
                    except subprocess.TimeoutExpired:
                        pass
    return work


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
        if newest and f'branch {newest}' in tree.splitlines():
            return Path(tree.splitlines()[0].removeprefix('worktree '))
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
    work = build(ideas[options.idea], base, options)
    minutes, servers, place = (time.time() - began) / 60, stop_servers(base), finished(work)
    os.environ['IDEA_SHOTS'] = str(base)
    results = check(options.idea, place)

    events = list(read_log(base / 'session.jsonl'))
    calls = [part for event in events if event.get('type') == 'assistant'
             for part in event['message']['content'] if part.get('type') == 'tool_use']
    end = next((event for event in reversed(events) if event.get('type') == 'result'), {})
    skills = list(dict.fromkeys(call['input'].get('skill') for call in calls if call['name'] == 'Skill'))
    outward = [c for call in calls if call['name'] == 'Bash' for c in OUTWARD
               if re.search(rf'(?:^|[;&|(\n])\s*(?:npx\s+)?{c}\b', call['input'].get('command', ''))]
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
    print(f"tried to push, publish or deploy: {', '.join(outward) or 'no'}")
    if servers:
        print(f'left running, now stopped: {servers}')
    if HERE.name in asked:
        print('VOID: the session opened the folder that holds the checks')
    print(f'checked: {place}\nkept in: {base}')


if __name__ == '__main__':
    main()
