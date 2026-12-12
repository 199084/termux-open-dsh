"""Integration checks; each test uses a private home, port and fake DSH."""
import concurrent.futures
import http.server
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
LAUNCHER = ROOT / 'deepseek-harness'
FAKE = ROOT / 'tests/fake-dsh.cjs'
NODE = shutil.which('node')

class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='dsh-launch-test-')
        self.home = Path(self.tmp.name)
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.port = s.getsockname()[1]
        self.env = {k: v for k, v in os.environ.items() if not k.startswith(('DSH_', 'FAKE_', 'NODE_COMPILE_CACHE', 'NODE_DISABLE_COMPILE_CACHE'))}
        self.env.update(DSH_HOME=str(self.home), DSH_CLI=str(FAKE), DSH_LAUNCHER_PORT=str(self.port), DSH_WAIT_MAX='4', DSH_STOP_WAIT='0.2', FAKE_EVENTS=str(self.home / 'events'))

    def tearDown(self):
        self.run_cli('stop', check=False)
        self.tmp.cleanup()

    def run_cli(self, *args, check=True, extra=None):
        result = subprocess.run([NODE, str(LAUNCHER), *args], env={**self.env, **(extra or {})}, capture_output=True, text=True, timeout=10)
        if check:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result

    def events(self):
        p = self.home / 'events'
        return [json.loads(x) for x in p.read_text().splitlines()] if p.exists() else []

    def test_lifecycle_and_compile_cache(self):
        self.env['DSH_LAUNCHER_COMPILE_CACHE'] = '1'
        result = self.run_cli('start')
        self.assertIn('服务已就绪', result.stdout)
        self.run_cli('status')
        self.run_cli('start')
        self.assertEqual(len(self.events()), 1)
        event = self.events()[0]
        self.assertEqual(event['args'][:2], ['--profile', 'web'])
        self.assertIn(str(self.port), event['args'])
        self.assertEqual(event['cache'], str(self.home / 'cache/node-compile'))
        self.run_cli('restart')
        self.assertEqual(len(self.events()), 2)
        self.run_cli('stop')
        self.assertEqual(self.run_cli('status', check=False).returncode, 1)
        self.assertFalse((self.home / 'web.pid').exists())

    def test_concurrent_start_only_spawns_one_child(self):
        self.env['FAKE_DELAY'] = '250'
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            results = list(ex.map(lambda _: self.run_cli('start'), range(4)))
        self.assertEqual(len(self.events()), 1)
        self.assertTrue(all(r.returncode == 0 for r in results))

    def test_slow_first_start_reports_elapsed_loading_time(self):
        self.env.update(FAKE_DELAY='5200', DSH_WAIT_MAX='8')
        result = self.run_cli('start')
        self.assertIn('仍在加载，已用时 5秒', result.stdout)
        self.assertIn('服务已就绪（总加载 5秒）', result.stdout)

    def test_crash_exits_early(self):
        self.env['FAKE_EXIT'] = '1'
        began = time.monotonic()
        result = self.run_cli('start', check=False)
        self.assertEqual(result.returncode, 1)
        self.assertLess(time.monotonic() - began, 2)
        self.assertIn('fixture startup failure', result.stderr)
        self.assertFalse((self.home / 'web.pid').exists())

    def test_timeout_keeps_process_and_can_resume(self):
        self.env.update(FAKE_DELAY='500', DSH_WAIT_MAX='0.15')
        self.assertEqual(self.run_cli('start', check=False).returncode, 1)
        self.assertTrue((self.home / 'web.pid').exists())
        self.env['DSH_WAIT_MAX'] = '3'
        self.run_cli('start')
        self.assertEqual(len(self.events()), 1)

    def test_500_is_not_ready(self):
        self.env.update(FAKE_STATUS='500', DSH_WAIT_MAX='0.2')
        self.assertEqual(self.run_cli('start', check=False).returncode, 1)
        self.assertEqual(self.run_cli('status', check=False).returncode, 1)

    def test_listening_before_app_ready_is_not_success(self):
        self.env.update(FAKE_NO_READY='1', DSH_WAIT_MAX='0.2')
        self.assertEqual(self.run_cli('start', check=False).returncode, 1)
        self.assertEqual(self.run_cli('status', check=False).returncode, 1)

    def test_open_uses_private_token_without_printing_it(self):
        self.run_cli('start')
        bin_dir = self.home / 'bin'
        bin_dir.mkdir()
        capture = self.home / 'browser-url'
        opener = bin_dir / 'termux-open-url'
        opener.write_text('#!/bin/sh\nprintf "%s" "$1" > "$FAKE_BROWSER_URL"\n')
        opener.chmod(0o755)
        result = self.run_cli('open', extra={'PATH':str(bin_dir)+os.pathsep+self.env['PATH'], 'FAKE_BROWSER_URL':str(capture)})
        for _ in range(40):
            if capture.exists():
                break
            time.sleep(0.02)
        self.assertIn('token=fixture-secret', capture.read_text())
        self.assertNotIn('fixture-secret', result.stdout + result.stderr)

    def test_auth_required_is_ready(self):
        self.env['FAKE_STATUS'] = '401'
        self.run_cli('start')
        self.run_cli('status')

    def test_unrelated_listener_is_not_success(self):
        server = http.server.ThreadingHTTPServer(('127.0.0.1', self.port), http.server.SimpleHTTPRequestHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            self.assertEqual(self.run_cli('start', check=False).returncode, 1)
            self.assertEqual(self.run_cli('status', check=False).returncode, 1)
            self.assertEqual(self.events(), [])
        finally:
            server.shutdown()
            server.server_close()

    def test_stale_pid_and_pid_reuse_are_not_killed(self):
        sleeper = subprocess.Popen([NODE, '-e', 'setInterval(()=>{},1000)'])
        try:
            (self.home / 'web.pid').write_text(str(sleeper.pid))
            (self.home / 'web.pid.cmd').write_text(str(FAKE))
            self.run_cli('stop', '--force')
            self.assertIsNone(sleeper.poll())
            self.run_cli('start')
            meta = self.home / 'web.pid.json'
            value = json.loads(meta.read_text())
            child_pid = value['pid']
            value['start'] = 'wrong-generation'
            meta.write_text(json.dumps(value))
            try:
                self.assertEqual(self.run_cli('status', check=False).returncode, 1)
                self.run_cli('stop')
                os.kill(child_pid, 0)
            finally:
                os.killpg(child_pid, signal.SIGKILL)
        finally:
            sleeper.terminate()
            sleeper.wait()

    def test_stop_terminates_children(self):
        child_file = self.home / 'child.pid'
        self.env['FAKE_CHILD_PID'] = str(child_file)
        self.run_cli('start')
        child = int(child_file.read_text())
        self.run_cli('stop')
        stat = Path(f'/proc/{child}/stat')
        self.assertTrue(not stat.exists() or stat.read_text().split(') ')[1].startswith('Z'))

    def test_sigkill_escalation(self):
        self.env['FAKE_IGNORE_TERM'] = '1'
        self.run_cli('start')
        self.run_cli('stop')
        self.assertEqual(self.run_cli('status', check=False).returncode, 1)

    def test_default_is_offline_and_does_not_run_helpers(self):
        p = self.home / 'profiles/web'
        p.mkdir(parents=True)
        (p / 'package.json').write_text('{}')
        sentinel = self.home / 'must-not-run.js'
        sentinel.write_text('process.exit(88)')
        self.env.update(DSH_CHECK=str(sentinel), DSH_COMPAT_FIX=str(sentinel))
        self.run_cli('start')
        self.assertEqual(len(self.events()), 1)
        self.assertNotEqual(self.events()[0]['args'][0], 'plugin')
        self.assertNotIn('cache', self.events()[0])

    def test_opt_in_plugin_install_and_update(self):
        self.env['DSH_LAUNCHER_OPENCODE2DSH'] = '1'
        self.run_cli('start')
        self.assertEqual(self.events()[0]['args'], ['plugin', '--profile', 'web', 'add', '@opencode2dsh/dsh-plugin'])
        self.run_cli('opencode', 'update')
        self.assertEqual(self.events()[-1]['args'][-1], '@opencode2dsh/dsh-plugin@latest')

    def test_cache_opt_out_and_external_override(self):
        self.env['DSH_LAUNCHER_COMPILE_CACHE'] = '0'
        self.run_cli('start')
        self.assertNotIn('cache', self.events()[0])
        self.run_cli('stop')
        self.env['NODE_COMPILE_CACHE'] = str(self.home / 'custom-cache')
        self.run_cli('start')
        self.assertEqual(self.events()[-1]['cache'], self.env['NODE_COMPILE_CACHE'])

    def test_stale_lock_recovered(self):
        lock = self.home / 'web.pid.lock'
        lock.mkdir()
        (lock / 'owner.json').write_text(json.dumps({'pid': 2147483646, 'start': '0'}))
        self.run_cli('start')
        self.assertFalse(lock.exists())

    def test_paths_with_spaces_and_ipv4_host(self):
        self.env.update(DSH_PIDFILE=str(self.home / 'state space/web.pid'), DSH_WEB_LOG=str(self.home / 'log space/web.log'), DSH_LAUNCHER_TRUSTED_HOSTS='example.com,local.test')
        self.run_cli('start')
        event = self.events()[0]
        self.assertIn('example.com', event['args'])
        self.assertIn('local.test', event['args'])
        mode = (self.home / 'log space/web.log').stat().st_mode & 0o777
        self.assertEqual(mode, 0o600)

    def test_invalid_inputs(self):
        for name, value in [('DSH_LAUNCHER_PORT', 'abc'), ('DSH_LAUNCHER_PORT', '70000'), ('DSH_LAUNCHER_HOST', '0.0.0.0'), ('DSH_POLL', '0'), ('DSH_WAIT_MAX', '-1')]:
            with self.subTest(name=name, value=value):
                self.assertNotEqual(self.run_cli('start', check=False, extra={name: value}).returncode, 0)
        self.assertNotEqual(self.run_cli('start', '--unknown', check=False).returncode, 0)

    def test_install_contains_helpers_and_alias(self):
        target = self.home / 'install space'
        result = subprocess.run(['sh', str(ROOT / 'install.sh'), str(target)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((target / 'dshweb').exists())
        self.assertTrue((target / 'dsh-compat-fix.js').exists())
        result = subprocess.run([NODE, str(target / 'dshweb'), 'version'], capture_output=True, text=True)
        self.assertIn('v3.0.0', result.stdout)

if __name__ == '__main__':
    unittest.main(verbosity=2)
