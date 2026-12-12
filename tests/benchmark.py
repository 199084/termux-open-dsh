"""Real DSH comparison in an isolated home (no user profile, plugins or MCP).
Usage: python3 tests/benchmark.py --baseline /path/to/v2-launcher --runs 3
Use --compile-cache on to measure optional compilation caching.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('--baseline', required=True)
parser.add_argument('--runs', type=int, default=3)
parser.add_argument('--output')
parser.add_argument('--compile-cache', choices=['on','off'], default='off')
parser.add_argument('--variant', choices=['both','v2','v3'], default='both')
options = parser.parse_args()
root = Path(__file__).resolve().parents[1]
node = shutil.which('node')
cli = Path(shutil.which('dsh')).resolve()
results = []
with tempfile.TemporaryDirectory(prefix='dsh-real-bench-') as tmp:
    home = Path(tmp)
    p = home / 'profiles/web'
    p.mkdir(parents=True)
    (p / 'package.json').write_text(json.dumps({'name':'dsh-profile-web','private':True,'dsh':{'profile':{'bundles':['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}}}))
    (p / 'cordis.patch.yml').write_text('[]\n')
    (p / 'cordis.yml').write_text('[]\n')
    (p / 'node_modules').symlink_to(cli.parents[1] / 'node_modules', target_is_directory=True)
    node_modules=cli.parents[1]/'node_modules'
    for name in ['@deepseek-ai/dsh-app-boot','@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']:
        manifest=node_modules/name/'package.json'
        if manifest.exists():
            print(json.dumps({'package':name,'version':json.loads(manifest.read_text()).get('version')}),flush=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port = sock.getsockname()[1]
    env = {k:v for k,v in os.environ.items() if not k.startswith(('DSH_', 'NODE_COMPILE_CACHE', 'NODE_DISABLE_COMPILE_CACHE'))}
    env.update(DSH_HOME=str(home), DSH_CLI=str(cli), DSH_PROFILE_DIR=str(p), DSH_PROFILE_NAME='web', DSH_LAUNCHER_PORT=str(port), DSH_PIDFILE=str(home/'web.pid'), DSH_WEB_LOG=str(home/'web.log'), DSH_WAIT_MAX='120', DSH_STOP_WAIT='10', DSH_LAUNCHER_DIR=str(root), DSH_LAUNCHER_OPENCODE2DSH='0', DSH_TELEMETRY_DISABLED='1')
    env['DSH_LAUNCHER_COMPILE_CACHE']='1' if options.compile_cache=='on' else '0'
    def stop():
        result = subprocess.run([node,str(root/'deepseek-harness'),'stop'],env=env,capture_output=True,text=True,timeout=20)
        if result.returncode: raise RuntimeError(result.stdout+result.stderr)
    variants = []
    for run in range(options.runs):
        if options.variant in ['both','v2']: variants.append(('v2', ['sh', options.baseline]))
        if options.variant in ['both','v3']: variants.append(('v3', [node, str(root/'deepseek-harness')]))
    try:
        for i,(label,cmd) in enumerate(variants):
            stop()
            began=time.monotonic()
            result=subprocess.run(cmd+['start'],env=env,capture_output=True,text=True,timeout=140)
            cli_elapsed=time.monotonic()-began
            # v2 returns on the first HTTP response, before DSH commits app readiness.
            # Include that remaining initialization in BOTH versions' total time.
            log=''
            while time.monotonic()-began < 120:
                log=(home/'web.log').read_text() if (home/'web.log').exists() else ''
                if result.returncode or 'dsh web: http' in log: break
                time.sleep(0.05)
            elapsed=time.monotonic()-began
            record={'version':label,'run':sum(x['version']==label for x in results)+1,'seconds':round(elapsed,3),'cli_seconds':round(cli_elapsed,3),'exit':result.returncode,'app_ready':'dsh web: http' in log}
            results.append(record)
            stop()
            cache_files=[x for x in (home/'cache/node-compile').rglob('*') if x.is_file()]
            record['cache_files_after_stop']=len(cache_files)
            record['cache_bytes_after_stop']=sum(x.stat().st_size for x in cache_files)
            print(json.dumps(record),flush=True)
            if result.returncode or not record['app_ready']:
                print((result.stdout+result.stderr)[-3000:],flush=True)
                print(log[-4000:],flush=True)
                break
    finally:
        stop()
if options.output:
    Path(options.output).write_text(json.dumps(results,indent=2)+'\n')
