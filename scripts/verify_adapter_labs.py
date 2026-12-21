"""Exercise each local database, queue, and notification adapter via its HTTP API."""

import argparse
import time
from uuid import uuid4

import httpx


ADAPTERS = {
    **{name: ('upsert', 'stored') for name in ('mongodb', 'mysql', 'dynamodb', 'elasticsearch', 'neo4j', 'memgraph', 'oracle', 'redis')},
    **{name: ('publish', 'published') for name in ('kafka', 'rabbitmq', 'nats')},
    **{name: ('notify', 'messageId') for name in ('sqs', 'sns')},
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('adapters', choices=[*ADAPTERS, 'all'], nargs='+')
    args = parser.parse_args()
    names = list(ADAPTERS) if 'all' in args.adapters else args.adapters
    record = {'key': f'verify-{uuid4()}', 'data': {'synthetic': True, 'state': 'verified'}}
    failures = []
    with httpx.Client(base_url='http://127.0.0.1:8004', headers={'X-Tenant-Id': 'lab-verification'}, timeout=12) as client:
        for name in names:
            action, expected = ADAPTERS[name]
            deadline = time.monotonic() + 30
            while True:
                try:
                    response = client.post(f'/v1/adapters/{name}/{action}', json=record)
                    response.raise_for_status()
                    result = response.json()
                    if result.get('adapter') != name or not result.get(expected):
                        raise ValueError('Adapter response did not confirm the requested operation')
                    print(f'{name}: {action} confirmed', flush=True)
                    break
                except (ValueError, httpx.HTTPError) as exc:
                    if time.monotonic() >= deadline:
                        failures.append(f'{name}: {exc}')
                        break
                    time.sleep(2)
    if failures:
        raise SystemExit('\n'.join(failures))


if __name__ == '__main__':
    main()
