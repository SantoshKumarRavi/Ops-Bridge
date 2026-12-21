"""Start the real OpsBridge client-demo workflow on loopback without Docker."""

import argparse
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time

from dotenv import dotenv_values
import httpx
import redis


ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / '.demo'
SERVICES = ROOT / 'services'
MODULES = ROOT / 'node_modules'
HOST = '127.0.0.1'
PYTHON = sys.executable
PROVIDER_ENV = ('OPENROUTER_API_KEY', 'OPENROUTER_MODEL', 'DEFAULT_LLM_PROVIDER')


def check_ports(ports):
    for port in ports:
        with socket.socket() as sock:
            try:
                sock.bind((HOST, port))
            except OSError as exc:
                raise RuntimeError(f'Local demo port {port} is unavailable.') from exc


def terminate(process):
    if process.poll() is not None:
        return
    if os.name == 'nt':
        subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    else:
        process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def run_demo(offline):
    integration_jars = sorted((SERVICES / 'integration-service' / 'build' / 'libs').glob('*.jar'))
    integration_jar = next((jar for jar in integration_jars if not jar.name.endswith('-plain.jar')), None)
    if integration_jar is None:
        raise RuntimeError('Build the integration service with Gradle bootJar before starting the demo.')
    check_ports([3000, 4173, 4200, 5173, 8001, 8002, 8080, 8083])
    redis_url = os.getenv('OPSBRIDGE_DEMO_REDIS_URL', 'redis://127.0.0.1:6379/11')
    try:
        with redis.Redis.from_url(redis_url, socket_connect_timeout=2, socket_timeout=2) as broker:
            broker.ping()
    except redis.RedisError as exc:
        raise RuntimeError('Start a local Redis server before running the demo. See docs/interview-demo.md.') from exc

    STATE.mkdir(exist_ok=True)
    # Keep provider credentials in the AI subprocess. Use a synthetic-only catalog with no external connector credentials.
    env = {key: value for key, value in os.environ.items() if key.upper() in {
        'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
        'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'JAVA_HOME', 'LANG',
        'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
    }}
    env.update(APP_ENV='demo', NO_PROXY='localhost,127.0.0.1', PYTHONUNBUFFERED='1')
    config = dotenv_values(ROOT / '.env')
    ai_env = {key: os.environ.get(key, config.get(key) or '') for key in PROVIDER_ENV}
    ai_env.update(OPSBRIDGE_DEMO_POLICY=str(ROOT / 'policies' / 'onboarding-india-demo.md'),
                  LLM_FALLBACK_PROVIDERS='')
    if offline:
        ai_env.update(DEFAULT_LLM_PROVIDER='mock', OPENROUTER_API_KEY='')
    django_env = dict(DJANGO_SETTINGS_MODULE='config.demo_settings', OPSBRIDGE_SQLITE_PATH=str(STATE / 'cases.sqlite3'),
                      MEDIA_ROOT=str(STATE / 'uploads'), RABBITMQ_URL=redis_url, REDIS_URL=redis_url,
                      AI_SERVICE_URL=f'http://{HOST}:8002')
    compliance_dir = SERVICES / 'compliance-api'
    node = shutil.which('node')
    java = shutil.which('java')
    if not node or not java:
        raise RuntimeError('Install Node.js and Java before starting the demo.')
    node = subprocess.check_output([node, '-p', 'process.execPath'], text=True, env=env).strip()

    processes = []

    def launch(name, command, cwd, extra_env=None, url=None, ready_text=None):
        log = STATE / f'{name}.log'
        with log.open('w', encoding='utf-8') as output:
            process = subprocess.Popen([str(part) for part in command], cwd=cwd,
                                       env=env | (extra_env or {}), stdout=output, stderr=subprocess.STDOUT,
                                       creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0)
        processes.append((name, process, log, url, ready_text))

    try:
        subprocess.run([PYTHON, 'manage.py', 'migrate', '--noinput'], cwd=compliance_dir,
                       env=env | django_env, check=True)
        subprocess.run([node, str(MODULES / 'typescript' / 'bin' / 'tsc'), '-p', 'packages/api-client/tsconfig.json'],
                       cwd=ROOT, env=env, check=True)
        launch('ai-runtime', [PYTHON, '-m', 'uvicorn', 'app.main:app', '--host', HOST, '--port', '8002'],
               SERVICES / 'ai-runtime', ai_env, f'http://{HOST}:8002/health')
        launch('compliance-api', [PYTHON, 'manage.py', 'runserver', f'{HOST}:8001', '--noreload'],
               compliance_dir, django_env, f'http://{HOST}:8001/health')
        launch('celery-worker', [PYTHON, '-m', 'celery', '-A', 'config', 'worker', '--pool=solo', '--loglevel=INFO',
                                '--concurrency=1', '--without-gossip', '--without-mingle', '--without-heartbeat'],
               compliance_dir, django_env, ready_text=' ready.')
        launch('integration-service', [java, '-jar', integration_jar, f'--server.address={HOST}'],
               ROOT, {'COMPLIANCE_API_BASE_URL': f'http://{HOST}:8001'}, f'http://{HOST}:8083/actuator/health')
        launch('api-gateway', [node, 'src/server.js'], SERVICES / 'api-gateway',
               dict(BIND_HOST=HOST, DEV_IDENTITY_ENABLED='true', COMPLIANCE_SERVICE_URL=f'http://{HOST}:8001',
                    AI_SERVICE_URL=f'http://{HOST}:8002', INTEGRATION_SERVICE_URL=f'http://{HOST}:8083'),
               f'http://{HOST}:8080/health')
        launch('worker-portal', [node, MODULES / 'next' / 'dist' / 'bin' / 'next', 'dev', '--hostname', HOST, '-p', '3000'],
               ROOT / 'apps' / 'worker-portal', url='http://localhost:3000')
        launch('compliance-console', [node, MODULES / '@angular' / 'cli' / 'bin' / 'ng.js', 'serve', '--host', HOST, '--port', '4200'],
               ROOT / 'apps' / 'compliance-console', url='http://localhost:4200')
        for name, port in [('operations-dashboard', 5173), ('integration-console', 4173)]:
            launch(name, [node, MODULES / 'vite' / 'bin' / 'vite.js', '--host', HOST, '--port', str(port), '--strictPort'],
                   ROOT / 'apps' / name, {'VITE_REALTIME_ENABLED': 'false'}, f'http://localhost:{port}')

        deadline = time.monotonic() + 180
        ready = set()
        with httpx.Client(trust_env=False) as client:
            while len(ready) != len(processes):
                for name, process, log, url, ready_text in processes:
                    if process.poll() is not None:
                        raise RuntimeError(f'{name} exited. See {log}')
                    if name in ready:
                        continue
                    if ready_text:
                        healthy = ready_text in log.read_text(encoding='utf-8', errors='replace')
                    else:
                        try:
                            healthy = client.get(url, timeout=2).status_code == 200
                        except httpx.HTTPError:
                            healthy = False
                    if healthy:
                        ready.add(name)
                        print(f'{name} ready', flush=True)
                if time.monotonic() > deadline:
                    pending = ', '.join(name for name, *_ in processes if name not in ready)
                    raise RuntimeError(f'Timed out starting {pending}. See logs in {STATE}')
                if len(ready) != len(processes):
                    time.sleep(0.25)
            provider = client.get(f'http://{HOST}:8002/health', timeout=2).json()['provider']
            catalog = client.get(f'http://{HOST}:8080/api/v1/integrations', timeout=5)
            if catalog.status_code != 200 or not catalog.json().get('items'):
                raise RuntimeError(f'The gateway could not load the connector catalog. See logs in {STATE}')

        print(f'\nOpsBridge demo ready. Extraction provider: {provider}.', flush=True)
        print('Operations http://localhost:5173 | Worker http://localhost:3000 | '
              'Review http://localhost:4200 | Integrations http://localhost:4173', flush=True)
        print('Keep this process running. Press Ctrl+C to stop the demo.', flush=True)
        while True:
            for name, process, log, *_ in processes:
                if process.poll() is not None:
                    raise RuntimeError(f'{name} exited. See {log}')
            time.sleep(1)
    finally:
        for _, process, *_ in reversed(processes):
            terminate(process)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--offline', action='store_true', help='Use manual review without making external model requests.')
    try:
        run_demo(parser.parse_args().offline)
    except KeyboardInterrupt:
        print('\nOpsBridge demo stopped.')
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
