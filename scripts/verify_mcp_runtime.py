"""Run the local MCP server over stdio, with an optional Compose case check."""

import asyncio
import json
import os
from pathlib import Path
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


ROOT = Path(__file__).resolve().parents[1]
TOOLS = {'get_onboarding_case', 'list_onboarding_cases', 'search_onboarding_policy', 'outline_onboarding_automation'}


async def checked_tool(session, name, arguments):
    reply = await session.call_tool(name, arguments)
    if reply.isError:
        raise RuntimeError(f'MCP tool {name} returned an error.')
    return reply.structuredContent or json.loads(reply.content[0].text)


async def main():
    report_path = os.getenv('DEMO_CASE_REPORT_PATH')
    report = json.loads(Path(report_path).read_text(encoding='utf-8')) if report_path else None
    environment = dict(os.environ)
    if report:
        environment['OPSBRIDGE_MCP_TENANT_ID'] = report['tenantId']
    server = StdioServerParameters(command=sys.executable, args=[str(ROOT / 'services/mcp-server/server.py')], env=environment)
    async with stdio_client(server) as (reader, writer):
        async with ClientSession(reader, writer) as session:
            await session.initialize()
            assert {tool.name for tool in (await session.list_tools()).tools} == TOOLS
            outline = await checked_tool(session, 'outline_onboarding_automation', {'description': 'Synthetic onboarding walkthrough'})
            assert outline['execution_status'] == 'not_started' and outline['requires_human_approval']
            if report:
                case = await checked_tool(session, 'get_onboarding_case', {'case_id': report['caseId']})
                assert case['id'] == report['caseId'] and case['tenant_id'] == report['tenantId']
                cursor = None
                found_case = False
                for _ in range(20):
                    arguments = {'limit': 20}
                    if cursor:
                        arguments['cursor'] = cursor
                    cases = await checked_tool(session, 'list_onboarding_cases', arguments)
                    found_case = found_case or any(item['id'] == report['caseId'] for item in cases['items'])
                    cursor = cases.get('next_cursor')
                    if found_case or not cursor:
                        break
                assert found_case, 'MCP case listing did not expose the known tenant case across cursor pages.'
                results = await checked_tool(session, 'search_onboarding_policy', {'query': 'identity document low extraction confidence'})
                assert any(item['title'] == 'Identity Document Review' for item in results['items'])
    print('MCP stdio tools and workflow outline verified.' + (' Case and policy queries also verified.' if report else ''))


if __name__ == '__main__':
    asyncio.run(main())
