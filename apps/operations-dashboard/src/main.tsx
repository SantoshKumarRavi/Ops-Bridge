import React from 'react';
import { createRoot } from 'react-dom/client';
import { createOpsBridgeAuth } from '../../../packages/auth-client/src/index';
import { createOpsBridgeClient, type CasePage } from '@opsbridge/api-client';
import { Activity, ArrowUpRight, Clock3, FileCheck2, Plug, Plus, Search, ShieldCheck, Users, Workflow as WorkflowIcon } from 'lucide-react';
import './style.css';
import { recruitingGraph } from './recruiting';

const hostedWorkflows = import.meta.env.VITE_HOSTED_WORKFLOWS === 'true';
const hostedOverview = hostedWorkflows && new URLSearchParams(location.search).get('view') === 'operations';
const showCases = !hostedWorkflows || hostedOverview;
const apiUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8080/api/v1';
const workerUrl = hostedWorkflows ? 'https://opsbridge-intake.onrender.com/' : import.meta.env.VITE_WORKER_PORTAL_URL ?? 'http://localhost:3000';
const reviewUrl = hostedWorkflows ? 'https://opsbridge-intake.onrender.com/review/' : import.meta.env.VITE_COMPLIANCE_CONSOLE_URL ?? 'http://localhost:4200';
const integrationUrl = hostedWorkflows ? 'https://opsbridge-connectors.onrender.com/' : import.meta.env.VITE_INTEGRATION_CONSOLE_URL ?? 'http://localhost:4173';
const creatorDefault = 'SantoshKumarRavi';
const readable = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
type Node = {id: string; type: string; label: string; settings: Record<string, unknown>; position: {x: number; y: number}};
type Edge = {source: string; target: string; sourceHandle: string};
type Workflow = {id: string; version: number; name: string; nodes: Node[]; edges: Edge[]; creatorName: string; createdBy: string};
type Catalog = {type: string; label: string; group?: string; inputs?: string[]; outputs?: Record<string, string>; defaultSettings?: Node['settings']};
type Run = {runId: string; workflowId: string; status: string; state: Record<string, any>; providerSafety?: {outboundMessagesSent: boolean; externalPaymentsSent: boolean}};
type CaseItem = NonNullable<CasePage['items']>[number];

const policyTitle = 'Synthetic product review incentive policy';
const policyText = `Synthetic demo policy: invite only synthetic participants who have opted into a research panel. Clearly disclose any incentive before participation. A $10 simulated reward is for honest, substantive product feedback whether positive or negative; never require an endorsement, a particular rating, or public review. Count one reward per verified completed review. A completion claim should include concrete product use, features or usability observations, and specific feedback. If a claim is vague, ask one clear follow-up question and keep it pending for a person. AI checks are advisory; an authorized human must approve any reward. The reward ledger in this demo is simulated and must never send real funds. If asked about credit status, check the tenant-scoped ledger and report its recorded status accurately. If there is no reply, schedule one polite follow-up after the configured delay. Outbound messages in this demo are drafts only; no LinkedIn account is connected and no message is sent.`;

function starterGraph(name = 'Synthetic product review outreach') {
  const node = (id: string, type: string, label: string, x: number, y: number, settings: Record<string, unknown> = {}): Node => ({id, type, label, position: {x, y}, settings});
  const nodes = [
    node('trigger', 'trigger', 'Campaign or inbound event', 30, 35),
    node('outreach', 'outreach', 'Draft opted-in invitation', 320, 35, {incentive_amount: 10, message: 'We invite you to share honest product feedback. A $10 simulated reward is available after a verified review. Participation is optional.'}),
    node('reply_router', 'reply_router', 'Reply or no-reply?', 620, 35),
    node('follow_up', 'follow_up', 'Schedule polite reminder', 920, 35, {delay_seconds: 86400, message: 'A quick follow-up on our product research invitation. Participation is optional; reply here if you have questions.'}),
    node('policy_rag', 'policy_rag', 'Retrieve tenant policy', 920, 205),
    node('review_evaluation', 'review_evaluation', 'Evaluate review claim', 620, 205),
    node('decision_router', 'decision_router', 'Review, manual review, clarify, or status?', 320, 205),
    node('clarification', 'clarification', 'Draft clarification', 30, 205),
    node('approval_gate', 'approval_gate', 'Human reward approval', 920, 405),
    node('approval_wait', 'approval_wait', 'Wait for reviewer', 1220, 405),
    node('simulated_ledger', 'simulated_ledger', 'Record simulated $10', 920, 575),
    node('acknowledgement', 'acknowledgement', 'Draft completion reply', 1220, 575),
    node('balance_lookup', 'balance_lookup', 'Check simulated ledger', 320, 405),
    node('status_reply', 'status_reply', 'Draft status response', 30, 405),
  ];
  const edge = (source: string, target: string, sourceHandle = 'default'): Edge => ({source, target, sourceHandle});
  const edges = [edge('trigger', 'outreach'), edge('outreach', 'reply_router'), edge('reply_router', 'policy_rag', 'reply'), edge('reply_router', 'follow_up', 'awaiting_reply'), edge('reply_router', 'balance_lookup', 'status_question'), edge('policy_rag', 'review_evaluation'), edge('review_evaluation', 'decision_router'), edge('decision_router', 'approval_gate', 'eligible'), edge('decision_router', 'approval_gate', 'manual_review'), edge('decision_router', 'clarification', 'clarification'), edge('decision_router', 'balance_lookup', 'status_question'), edge('approval_gate', 'simulated_ledger', 'approved'), edge('approval_gate', 'approval_wait', 'pending'), edge('simulated_ledger', 'acknowledgement'), edge('balance_lookup', 'status_reply')];
  return {name, nodes, edges};
}

function App({auth}: {auth: ReturnType<typeof createOpsBridgeAuth>}) {
  const api = React.useMemo(() => createOpsBridgeClient({baseUrl: apiUrl, getHeaders: () => auth.headers()}), [auth]);
  const [page, setPage] = React.useState<CasePage>();
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [selectedId, setSelectedId] = React.useState('');
  const [workflows, setWorkflows] = React.useState<Workflow[]>([]);
  const [workflow, setWorkflow] = React.useState<Workflow>();
  const [catalog, setCatalog] = React.useState<Catalog[]>([]);
  const [selectedNode, setSelectedNode] = React.useState('');
  const [addType, setAddType] = React.useState('message');
  const [connectSource, setConnectSource] = React.useState('');
  const [connectTarget, setConnectTarget] = React.useState('');
  const [connectHandle, setConnectHandle] = React.useState('default');
  const [inputText, setInputText] = React.useState(JSON.stringify({event_type: 'campaign', recipients: [{name: 'Synthetic participant A'}]}, null, 2));
  const [applicationInput, setApplicationInput] = React.useState('{\n  "listings": []\n}');
  const [portalInput, setPortalInput] = React.useState('{}');
  const [replyText, setReplyText] = React.useState('I tested the new project dashboard on two sample workflows. The status summary was clear, but the filter reset when I changed tabs. I suggest keeping filters between views and adding a short explanation beside the completion badge.');
  const [manualReviewNote, setManualReviewNote] = React.useState('');
  const [manualReviewConfirmed, setManualReviewConfirmed] = React.useState(false);
  const [activeRun, setActiveRun] = React.useState<Run>();
  const [busy, setBusy] = React.useState(false);
  const [jobTitle, setJobTitle] = React.useState('Product Operations Analyst');
  const [creatorName, setCreatorName] = React.useState(creatorDefault);
  const refreshing = React.useRef(false);
  const catalogByType = new Map(catalog.map(item => [item.type, item]));
  const workflowNodes = workflow?.nodes ?? [];
  const sourceCatalog = catalogByType.get(workflowNodes.find(node => node.id === connectSource)?.type ?? '');
  const edgeBranches = sourceCatalog?.outputs ? Object.keys(sourceCatalog.outputs) :
    ['default','reply','awaiting_reply','eligible','manual_review','clarification','status_question','approved','pending','revise'];
  const validTargets = workflowNodes.filter(node => {
    if (node.id === connectSource) return false;
    const target = catalogByType.get(node.type);
    if (sourceCatalog?.outputs) return target?.inputs?.includes(sourceCatalog.outputs[connectHandle]);
    if (target?.inputs) return sourceCatalog?.type === 'trigger' && connectHandle === 'default';
    return true;
  });
  const candidateWorkflow = workflowNodes.some(node => catalogByType.get(node.type)?.group);
  const unsavedGraph = workflow !== workflows.find(item => item.id === workflow?.id);

  const headers = React.useCallback(async () => ({
    ...await auth.headers(),
    'Content-Type': 'application/json',
    ...(hostedWorkflows ? {'X-OpsBridge-Portfolio': 'workflow'} : {}),
  }), [auth]);
  const request = React.useCallback(async (path: string, init: RequestInit = {}) => {
    const response = await fetch(`${apiUrl}${path}`, {...init, headers: {...await headers(), ...(init.headers ?? {})}});
    const data = response.status === 204 ? undefined : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : typeof data?.error === 'string' ? data.error : `Request failed (${response.status}).`);
    return data;
  }, [headers]);

  const refresh = React.useCallback(async () => {
    if (!showCases) return;
    if (refreshing.current) return;
    refreshing.current = true;
    try { setPage(hostedOverview ? await request('/overview') : await api.listCases()); setError(''); }
    catch { setError('The case service is unavailable. Try refreshing.'); }
    finally { refreshing.current = false; }
  }, [api, request]);

  const loadWorkflow = React.useCallback(async (id?: string) => {
    const result = await request('/workflows');
    setWorkflows(result.items);
    const chosen = result.items.find((item: Workflow) => item.id === (id ?? workflow?.id)) ?? result.items[0];
    setWorkflow(chosen);
    setSelectedNode(chosen?.nodes[0]?.id ?? '');
  }, [request, workflow?.id]);

  React.useEffect(() => {
    void refresh();
    if (hostedWorkflows) return;
    const poll = window.setInterval(() => { if (!document.hidden) void refresh(); }, 8000);
    const focus = () => void refresh();
    window.addEventListener('focus', focus);
    return () => { window.clearInterval(poll); window.removeEventListener('focus', focus); };
  }, [refresh]);

  React.useEffect(() => {
    let active = true;
    if (hostedOverview) return;
    void Promise.all([request('/workflows/nodes'), request('/workflows')]).then(async ([nodeResponse, wfResponse]) => {
      if (!active) return;
      setCatalog(nodeResponse.nodes);
      setAddType(nodeResponse.nodes[0]?.type ?? '');
      if (wfResponse.items.length) {
        let items: Workflow[] = wfResponse.items;
        let initial = items.find((item: Workflow) => item.name === 'Synthetic product review outreach') ?? items[0];
        const hasManualReviewRoute = initial.edges.some(edge => edge.source === 'decision_router' && edge.sourceHandle === 'manual_review');
        if (initial.name === 'Synthetic product review outreach' && !hasManualReviewRoute && initial.nodes.some(node => node.id === 'decision_router') && initial.nodes.some(node => node.id === 'approval_gate')) {
          const upgraded = await request(`/workflows/${initial.id}`, {method: 'PUT', body: JSON.stringify({name: initial.name, nodes: initial.nodes, edges: [...initial.edges, {source: 'decision_router', target: 'approval_gate', sourceHandle: 'manual_review'}], creator_name: initial.creatorName, version: initial.version})});
          items = items.map(item => item.id === upgraded.id ? upgraded : item);
          initial = upgraded;
          setNotice(`Updated the starter graph to version ${upgraded.version} with a manual-review route.`);
        }
        setWorkflows(items); setWorkflow(initial); setCreatorName(initial.creatorName); setSelectedNode(initial.nodes[0]?.id ?? ''); return;
      }
      await request('/ai/knowledge/policies', {method: 'POST', body: JSON.stringify({title: policyTitle, content: policyText})});
      const created = await request('/workflows', {method: 'POST', body: JSON.stringify({...starterGraph(), creator_name: creatorDefault})});
      if (active) { setWorkflows([created]); setWorkflow(created); setSelectedNode(created.nodes[0]?.id ?? ''); setNotice('Created the editable starter graph and indexed its synthetic tenant policy.'); }
    }).catch(problem => { if (active) setError(`Workflow editor: ${problem.message}`); });
    return () => { active = false; };
  }, [request]);

  React.useEffect(() => {
    if (hostedWorkflows || import.meta.env.VITE_REALTIME_ENABLED === 'false') return;
    let active = true; let socket: WebSocket | undefined; let retry: number | undefined;
    const connect = async () => {
      if (!active) return;
      try {
        const response = await fetch(`${apiUrl}/realtime/ticket`, {method: 'POST', headers: await auth.headers()});
        if (!response.ok) throw new Error('Realtime ticket unavailable');
        const {ticket, websocketUrl} = await response.json(); if (!active) return;
        const connection = new WebSocket(websocketUrl); socket = connection;
        connection.onopen = () => connection.send(JSON.stringify({type: 'authenticate', ticket}));
        connection.onmessage = ({data}) => { const type = JSON.parse(data).type; if (active && type !== 'heartbeat' && type !== 'connected') void refresh(); };
        connection.onerror = () => connection.close(); connection.onclose = () => { if (active) retry = window.setTimeout(connect, 3000); };
      } catch { if (active) retry = window.setTimeout(connect, 5000); }
    };
    void connect(); return () => { active = false; window.clearTimeout(retry); socket?.close(); };
  }, [auth, refresh]);

  const save = async () => {
    if (!workflow) return;
    setBusy(true); setError('');
    try {
      const body = JSON.stringify({name: workflow.name, nodes: workflow.nodes, edges: workflow.edges, creator_name: creatorName, version: workflow.version});
      const updated = await request(`/workflows/${workflow.id}`, {method: 'PUT', body});
      setWorkflow(updated); setWorkflows(workflows.map(item => item.id === updated.id ? updated : item)); setNotice(`Saved graph version ${updated.version}.`);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const createWorkflow = async (blank = false) => {
    setBusy(true); setError('');
    try {
      const name = `New workflow ${workflows.length + 1}`;
      const graph = blank ? {name, nodes: [{id: 'trigger', type: 'trigger', label: 'Event trigger',
        settings: {}, position: {x: 30, y: 35}}], edges: []} : starterGraph(name);
      const created = await request('/workflows', {method: 'POST', body: JSON.stringify({...graph, creator_name: creatorDefault})});
      setWorkflows([...workflows, created]); setWorkflow(created); setCreatorName(created.creatorName); setSelectedNode(created.nodes[0]?.id ?? ''); setActiveRun(undefined); setManualReviewNote(''); setManualReviewConfirmed(false);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const addNode = () => {
    if (!workflow) return;
    const definition = catalog.find(item => item.type === addType); if (!definition) return;
    let number = workflow.nodes.length + 1;
    const identifier = () => `${addType.replaceAll('_', '')}_${number}`;
    while (workflow.nodes.some(node => node.id === identifier())) number += 1;
    const id = identifier();
    const position = {x: 30 + (workflow.nodes.length % 5) * 285, y: 35 + Math.floor(workflow.nodes.length / 5) * 185};
    if (workflow.nodes.length > 1 && !candidateWorkflow && !definition.group) position.y += 725;
    const next = {...workflow, nodes: [...workflow.nodes, {id, type: addType, label: definition.label, settings: definition.defaultSettings ?? {}, position}]};
    setWorkflow(next); setSelectedNode(id);
  };

  const connectNodes = () => {
    if (!workflow || !connectSource || !connectTarget || connectSource === connectTarget) return;
    if (!validTargets.some(node => node.id === connectTarget)) return;
    if (workflow.edges.some(edge => edge.source === connectSource && edge.sourceHandle === connectHandle
      && (!sourceCatalog?.outputs || edge.target === connectTarget))) {
      setError(sourceCatalog?.outputs ? 'This connection already exists.' : `Source node already has a '${connectHandle}' branch.`);
      return;
    }
    setWorkflow({...workflow, edges: [...workflow.edges, {source: connectSource, target: connectTarget, sourceHandle: connectHandle}]});
  };

  const updateNode = (id: string, change: Partial<Node>) => {
    if (!workflow) return;
    setWorkflow({...workflow, nodes: workflow.nodes.map(node => node.id === id ? {...node, ...change} : node)});
  };

  const taskWorkflow = workflow?.nodes.some(node => node.type === 'workflow_task' || node.type === 'human_checkpoint');
  const checkpoint = activeRun?.state.checkpoint;

  const createRecruitingWorkflow = async () => {
    setBusy(true); setError('');
    try {
      const created: Workflow = await request('/workflows', {method: 'POST', body: JSON.stringify({...recruitingGraph(), creator_name: creatorDefault})});
      setWorkflows(items => [...items, created]); setWorkflow(created);
      setCreatorName(created.creatorName); setSelectedNode(created.nodes[0].id); setActiveRun(undefined);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const startCampaign = async () => {
    if (!workflow) return;
    setBusy(true); setError(''); setNotice(''); setManualReviewNote(''); setManualReviewConfirmed(false);
    try {
      const input = candidateWorkflow ? {application: JSON.parse(applicationInput)} :
        taskWorkflow ? {event_type: 'task', task_fields: {title: jobTitle, views: 40, applications: 2}} : JSON.parse(inputText);
      const result = await request(`/workflows/${workflow.id}/runs`, {method: 'POST', body: JSON.stringify({input})});
      setActiveRun(result); setPortalInput('{}'); setNotice(`Run ${result.runId} started.`);
    }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const resumeApplication = async () => {
    if (!workflow || !activeRun) return;
    setBusy(true); setError('');
    try {
      const input = {event_type: 'application_portal_result', application: {portal_results: JSON.parse(portalInput)}};
      const result = await request(`/workflows/${workflow.id}/runs/${activeRun.runId}/events`, {
        method: 'POST',
        headers: {'X-Provider-Event-Id': crypto.randomUUID()},
        body: JSON.stringify({input}),
      });
      setActiveRun(result); setPortalInput('{}'); setNotice('Simulated portal result recorded.');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const decideCheckpoint = async (decision: string) => {
    if (!workflow || !activeRun || !checkpoint || !manualReviewNote.trim()) return;
    setBusy(true); setError('');
    try {
      const input = {decision, checkpoint_node: checkpoint.node, review_note: manualReviewNote.trim()};
      const result = await request(`/workflows/${workflow.id}/runs/${activeRun.runId}/approve`, {method: 'POST', body: JSON.stringify(input)});
      setActiveRun(result); setManualReviewNote(''); setNotice('Recruiter decision recorded.');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const sendSyntheticEvent = async (eventType: 'reply' | 'status_question') => {
    if (!workflow || !activeRun) return;
    setBusy(true); setError(''); setManualReviewNote(''); setManualReviewConfirmed(false);
    try { const result = await request(`/workflows/${workflow.id}/runs/${activeRun.runId}/events`, {method: 'POST', headers: {'X-Provider-Event-Id': crypto.randomUUID()}, body: JSON.stringify({input: {event_type: eventType, reply_text: replyText, participant_id: 'synthetic-participant-001'}})}); setActiveRun(result); setNotice('Synthetic inbound event processed for this conversation. Replies are drafts until a real provider is explicitly configured.'); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    if (!workflow || !activeRun) return;
    const manualReviewRequired = Boolean(activeRun.state.review_evaluation?.manual_review_required);
    const reviewNote = manualReviewNote.trim();
    if (manualReviewRequired && (!manualReviewConfirmed || !reviewNote)) { setError('Confirm the evidence review and add a reviewer note before approving.'); return; }
    setBusy(true); setError('');
    try { const result = await request(`/workflows/${workflow.id}/runs/${activeRun.runId}/approve`, {method: 'POST', body: JSON.stringify(reviewNote ? {review_note: reviewNote} : {})}); setActiveRun(result); setNotice('Human approval recorded. The demo ledger entry is simulated; no money moved.'); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const addTestWorkflow = async () => {
    if (!workflow) return;
    setBusy(true);
    try { await request('/ai/knowledge/policies', {method: 'POST', body: JSON.stringify({title: policyTitle, content: policyText})}); setNotice('Synthetic tenant policy refreshed in the retrieval index.'); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  };

  const cases = page?.items ?? [];
  const visible = cases.filter(item => `${item.worker_name} ${item.id} ${item.role}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = cases.find(item => item.id === selectedId);
  const edgesFor = workflow?.edges ?? [];
  const nodesById = new Map((workflow?.nodes ?? []).map(node => [node.id, node]));

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-icon">O</span><b>opsbridge</b></div>
      <div className="workspace">DEMO WORKSPACE</div>
      <nav>
        <a className={showCases ? "active" : ""} href={hostedWorkflows ? "?view=operations" : "#overview"} aria-current={showCases ? "page" : undefined}><Activity size={18}/> Overview</a>
        {!hostedWorkflows && ["localhost","127.0.0.1"].includes(location.hostname) && <a href="http://127.0.0.1:5186/research.html" title="Start npm run research first"><Search size={18}/> Research studio</a>}
        {hostedWorkflows && <><a href="https://opsbridge-research.onrender.com/research.html"><Search size={18}/> Research studio</a><a href="https://opsbridge-intake.onrender.com/events/"><Activity size={18}/> Case events</a></>}
        <a className={showCases ? "" : "active"} href={hostedOverview ? "/#workflows" : "#workflows"}><WorkflowIcon size={18}/> Workflow builder</a>
        <a href={workerUrl}><Users size={18}/> Worker portal</a>
        <a href={reviewUrl}><ShieldCheck size={18}/> Review queue</a>
        <a href={integrationUrl}><Plug size={18}/> Integrations</a>
      </nav>
      <div className="side-bottom"><div><b>{auth.displayName}</b><small>Workspace operator</small></div></div>
    </aside>
    <main id="overview">
      <header><div><small>WORKSPACE / OPERATIONS</small><h1>{!showCases ? 'Workflow workspace' : 'Onboarding overview'}</h1></div><div className="header-actions">{auth.enabled && <button className="secondary" onClick={() => void auth.logout()}>Sign out</button>}{showCases && <a className="primary" href={workerUrl}>+ New worker</a>}</div></header>
      {showCases && <section className="metrics" aria-label="Case counts"><Metric title="Total cases" value={page?.total} icon={<Users/>}/><Metric title="Processing" value={page && cases.filter(item => item.status === 'processing').length} icon={<Clock3/>}/><Metric title="Needs review" value={page && cases.filter(item => item.status === 'review_required').length} icon={<FileCheck2/>}/><Metric title="Approved" value={page && cases.filter(item => item.status === 'approved').length} icon={<ShieldCheck/>}/></section>}

      {!hostedOverview && <section className="panel workflow-panel" id="workflows">
        <div className="workflow-head"><div><small>USER-AUTHORED · LANGGRAPH RUNTIME</small><h2>Workflow builder</h2><p>Create nodes and edges in this UI, then save a versioned graph that the runtime compiles and executes.</p></div><div className="workflow-head-actions"><select aria-label="Select workflow" value={workflow?.id ?? ''} onChange={event => {const picked = workflows.find(item => item.id === event.target.value); setWorkflow(picked); setCreatorName(picked?.creatorName ?? creatorDefault); setSelectedNode(picked?.nodes[0]?.id ?? ''); setActiveRun(undefined);}}>{workflows.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}</select><button className="secondary" onClick={() => void createWorkflow()} disabled={busy}><Plus size={15}/> New workflow</button><button className="secondary" onClick={() => void createWorkflow(true)} disabled={busy}>Blank workflow</button><button className="secondary" onClick={() => void createRecruitingWorkflow()} disabled={busy}>Recruiting template</button></div></div>
        <div className="workflow-meta"><label>Workflow name<input aria-label="Workflow name" value={workflow?.name ?? ''} onChange={event => workflow && setWorkflow({...workflow, name: event.target.value})}/></label><label>Creator shown in UI<input aria-label="Workflow creator" value={creatorName} onChange={event => setCreatorName(event.target.value)} maxLength={120}/></label><span>Author account · <b>@SantoshKumarRavi</b></span><span>Version · <b>{workflow?.version ?? '—'}</b></span></div>
        <div className="editor-tools">
          <label>Add node<select aria-label="Node type to add" value={addType} onChange={event => setAddType(event.target.value)}>
            <optgroup label="Workflow operators">{catalog.filter(item => !item.group).map(item => <option key={item.type} value={item.type}>{item.label}</option>)}</optgroup>
            <optgroup label="Job application agents">{catalog.filter(item => item.group).map(item => <option key={item.type} value={item.type}>{item.label}</option>)}</optgroup>
          </select></label>
          <button className="secondary" onClick={addNode} disabled={!workflow}><Plus size={15}/> Add node</button>
          <label>Connect from<select aria-label="Edge source" value={connectSource} onChange={event => {
            const id = event.target.value;
            const source = catalogByType.get(workflowNodes.find(node => node.id === id)?.type ?? '');
            setConnectSource(id); setConnectHandle(Object.keys(source?.outputs ?? {})[0] ?? 'default'); setConnectTarget('');
          }}><option value="">Select node</option>{workflowNodes.map(node => <option key={node.id} value={node.id}>{node.label}</option>)}</select></label>
          <label>Branch<select aria-label="Edge branch" value={connectHandle} onChange={event => {setConnectHandle(event.target.value); setConnectTarget('');}}>
            {edgeBranches.map(handle => <option key={handle} value={handle}>{sourceCatalog?.outputs ? readable(handle) : handle}</option>)}
          </select></label>
          <label>Connect to<select aria-label="Edge target" value={connectTarget} onChange={event => setConnectTarget(event.target.value)}>
            <option value="">Select node</option>{validTargets.map(node => <option key={node.id} value={node.id}>{node.label}</option>)}
          </select></label>
          <button className="secondary" onClick={connectNodes} disabled={!workflow || !connectTarget}><WorkflowIcon size={15}/> Add edge</button>
          <button className="primary" onClick={() => void save()} disabled={!workflow || busy}>{busy ? 'Working…' : 'Save graph'}</button>
        </div>
        <div className="canvas-viewport" aria-label="Workflow graph canvas"><div className="workflow-canvas" style={{height: `${Math.max(760, ...((workflow?.nodes ?? []).map(node => node.position.y + 155)))}px`, width: `${Math.max(1480, ...((workflow?.nodes ?? []).map(node => node.position.x + 275)))}px`}}>
          <svg className="edge-layer" aria-label="Workflow edges">{edgesFor.map((edge, index) => {const from = nodesById.get(edge.source); const to = nodesById.get(edge.target); if (!from || !to) return null; const x1=from.position.x+235,y1=from.position.y+70,x2=to.position.x,y2=to.position.y+70,middle=(x1+x2)/2; return <g key={`${edge.source}-${edge.sourceHandle}-${index}`}><path d={`M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`} markerEnd="url(#arrow)"/><text x={middle} y={(y1+y2)/2-6}>{edge.sourceHandle}</text></g>;})}<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z"/></marker></defs></svg>
          {workflow?.nodes.map(node => <article key={node.id} className={`workflow-node ${selectedNode === node.id ? 'chosen' : ''}`} style={{left: node.position.x, top: node.position.y}} onClick={() => setSelectedNode(node.id)}><button className="remove-node" aria-label={`Remove ${node.label}`} onClick={event => {event.stopPropagation(); setWorkflow({...workflow, nodes: workflow.nodes.filter(item => item.id !== node.id), edges: workflow.edges.filter(edge => edge.source !== node.id && edge.target !== node.id)}); setSelectedNode('');}}>×</button><small>{readable(node.type)}</small><b>{node.label}</b><code>{node.id}</code></article>)}
        </div></div>
        {workflow && selectedNode && <NodeInspector key={`${workflow.id}:${selectedNode}`} node={nodesById.get(selectedNode)} operator={catalogByType.get(nodesById.get(selectedNode)?.type ?? '')} onChange={change => updateNode(selectedNode, change)} onPosition={position => updateNode(selectedNode, {position})}/>}
        {candidateWorkflow && workflow && edgesFor.length > 0 && <details className="workflow-runner"><summary>Manage connections</summary><ul>
          {edgesFor.map((edge, index) => <li key={`${edge.source}-${edge.sourceHandle}-${edge.target}`}>
            {nodesById.get(edge.source)?.label} · {readable(edge.sourceHandle)} → {nodesById.get(edge.target)?.label}{' '}
            <button className="secondary" onClick={() => setWorkflow({...workflow, edges: edgesFor.filter((_, i) => i !== index)})}>Remove connection</button>
          </li>)}
        </ul></details>}
        {candidateWorkflow ? <div className="workflow-runner">
          <h3>Run job application agents</h3>
          <p>Use synthetic listings and profile data. This workspace simulates portal activity.</p>
          <label>Application input (JSON)<textarea value={applicationInput} onChange={event => setApplicationInput(event.target.value)}/></label>
          <button className="primary" onClick={() => void startCampaign()} disabled={busy || unsavedGraph}>Run saved graph</button>
          {unsavedGraph && <small>Save the graph to run these edits.</small>}
          {activeRun?.status === 'awaiting_handoff' && <div className="manual-review-panel">
            <label>Simulated portal results (JSON)<textarea value={portalInput} onChange={event => setPortalInput(event.target.value)}/></label>
            <button className="secondary" onClick={() => void resumeApplication()} disabled={busy}>Resume handoff</button>
          </div>}
        </div> : taskWorkflow ? <div className="workflow-runner">
          <h3>Run the synthetic recruiting workflow</h3>
          <label>Job title<input value={jobTitle} maxLength={120} onChange={event => setJobTitle(event.target.value)}/></label>
          <button className="primary" onClick={() => void startCampaign()} disabled={busy}>Run recruiting workflow</button>
          {checkpoint?.status === 'awaiting_human' && <div className="manual-review-panel">
            <b>{checkpoint.label}</b>
            <label>Recruiter decision note<textarea value={manualReviewNote} maxLength={1000} onChange={event => setManualReviewNote(event.target.value)}/></label>
            {checkpoint.choices.map((choice: string) => <button key={choice} className="secondary" onClick={() => void decideCheckpoint(choice)} disabled={busy || !manualReviewNote.trim()}>{choice === 'revise' ? 'Request revision' : 'Approve and continue'}</button>)}
          </div>}
        </div> : <>
        <div className="workflow-disclosure"><b>Simulator boundary:</b> LinkedIn nodes create drafts and accept synthetic inbound webhook events only. They do not connect to LinkedIn or send messages. Rewards are a local ledger simulation. The AI checks policy and review detail; a human must approve a reward.</div>
        <div className="workflow-runner"><div><h3>Run the synthetic outreach scenario</h3><p>Use a campaign to create a local draft, then inject a reply or a reward status question into the same conversation.</p></div><div className="runner-inputs"><label>Campaign input (JSON)<textarea aria-label="Campaign input JSON" value={inputText} onChange={event => setInputText(event.target.value)}/></label><button className="primary" onClick={() => void startCampaign()} disabled={!workflow || busy}>Run campaign draft</button></div>
          <label>Simulated participant reply<textarea aria-label="Synthetic participant reply" value={replyText} onChange={event => setReplyText(event.target.value)}/></label>{activeRun?.state.review_evaluation?.manual_review_required && <div className="manual-review-panel"><label>Manual review note<textarea aria-label="Manual review note" value={manualReviewNote} onChange={event => setManualReviewNote(event.target.value)} maxLength={1000} placeholder="Explain which reply details meet the tenant policy."/></label><label><input aria-label="I reviewed the evidence" type="checkbox" checked={manualReviewConfirmed} onChange={event => setManualReviewConfirmed(event.target.checked)}/> I reviewed the reply and policy evidence myself.</label></div>}<div className="runner-actions"><button className="secondary" onClick={() => void sendSyntheticEvent('reply')} disabled={!activeRun || busy}>Inject product review reply</button><button className="secondary" onClick={() => void sendSyntheticEvent('status_question')} disabled={!activeRun || busy}>Ask “Was my reward credited?”</button><button className="secondary" onClick={() => void approve()} disabled={!activeRun || activeRun.status !== 'awaiting_human' || busy || Boolean(activeRun.state.review_evaluation?.manual_review_required && (!manualReviewNote.trim() || !manualReviewConfirmed))}>{activeRun?.state.review_evaluation?.manual_review_required ? 'Approve after manual review' : 'Approve simulated reward'}</button><button className="secondary" onClick={() => void addTestWorkflow()} disabled={busy}>Re-index demo policy</button></div>
        </div>
        </>}
        {activeRun && <RunDetails run={activeRun}/>}
        {notice && <p className="feedback success" role="status">{notice}</p>}{error && <p className="feedback error" role="alert">{error}</p>}
      </section>}

      {showCases && <section className="panel case-panel"><div className="panel-head"><div><h2>Recent onboarding cases</h2><p>Track documents, decisions, and case activity.</p></div><label className="search"><Search size={16}/><input aria-label="Search worker or case" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search worker or case"/></label></div>{error && <p className="case-feedback" role="alert">{error}</p>}{!page && !error && <p className="case-feedback" role="status">Loading cases…</p>}{page && !visible.length && <p className="case-feedback">{query ? 'No matching cases.' : 'No cases yet. Add a worker to get started.'}</p>}{visible.length > 0 && <div className="table-wrap"><table><thead><tr><th>Worker</th><th>Role</th><th>Status</th><th>Documents</th><th>Updated</th><th>Activity</th></tr></thead><tbody>{visible.map(item => <tr key={item.id}><td><b>{item.worker_name}</b><small>{item.id.slice(0, 8)}</small></td><td>{item.role || 'Unspecified role'}</td><td><span className={`badge ${item.status}`}>{readable(item.status)}</span></td><td>{item.documents.length}</td><td>{new Date(item.updated_at).toLocaleString()}</td><td><button className="icon" aria-label={`View activity for ${item.worker_name}`} aria-expanded={selectedId === item.id} onClick={() => setSelectedId(selectedId === item.id ? '' : item.id)}><ArrowUpRight size={17}/></button></td></tr>)}</tbody></table></div>}<footer><span>{page && `Showing ${visible.length} of ${page.total} cases${page.next_cursor ? ' · Status counts reflect recent cases' : ''}`}</span><button onClick={() => void refresh()}>Refresh cases</button></footer></section>}
      {selected && <section className="panel case-activity" aria-label="Case activity"><h2>{selected.worker_name} · Case activity</h2><p>{selected.id}</p>{selected.decision_reason && <p><b>Decision reason</b> · {selected.decision_reason}</p>}<ol>{selected.audit_events.map(event => <li key={event.id}><b>{readable(event.event_type.replaceAll('.', ' · '))}</b><span>{event.actor_id} · {new Date(event.created_at).toLocaleString()}</span>{typeof event.details.provider === 'string' && <span>Extraction provider · {event.details.provider}{typeof event.details.model === 'string' && event.details.model !== 'none' ? ` · ${event.details.model}` : ''}</span>}</li>)}</ol></section>}
    </main>
  </div>;
}

function NodeInspector({node, operator, onChange, onPosition}: {node?: Node; operator?: Catalog; onChange: (change: Partial<Node>) => void; onPosition: (position: Node['position']) => void}) {
  const [settings, setSettings] = React.useState(() => JSON.stringify(node?.settings ?? {}, null, 2));
  if (!node) return null;
  return <details className="node-inspector" open><summary>Selected node settings · {node.label}</summary><div><label>Node label<input value={node.label} onChange={event => onChange({label: event.target.value})}/></label><label>Node ID<input value={node.id} readOnly/></label><label>X position<input type="number" min="0" max="5000" value={node.position.x} onChange={event => onPosition({...node.position, x: Number(event.target.value)})}/></label><label>Y position<input type="number" min="0" max="5000" value={node.position.y} onChange={event => onPosition({...node.position, y: Number(event.target.value)})}/></label><label className="settings-field">Operator settings (JSON)<textarea value={settings} onChange={event => {setSettings(event.target.value); try {const value=JSON.parse(event.target.value); if (value && typeof value === 'object' && !Array.isArray(value)) onChange({settings: value});} catch { /* invalid edits remain visible until corrected */ }}}/></label></div>
    {operator?.outputs && <p>Accepts {operator.inputs?.join(', ') || 'run input'}. Outputs {Object.entries(operator.outputs).map(([branch, type]) => `${readable(branch)} (${type})`).join(', ')}.</p>}
  </details>;
}

type ApplicationResult = {
  label: string;
  coverage?: {board: string; keyword: string; work_mode: string; status: string; evidence: string}[];
  outputs: Record<string, {title?: string; listing_id?: string; job?: {title: string; board: string; listing_id: string}; status?: string; next_action?: string; reasons?: string[]; receipt?: string}[]>;
};

function ApplicationRunDetails({results}: {results: Record<string, ApplicationResult>}) {
  return <>{Object.entries(results).map(([id, result]) => <div className="run-card" key={id}>
    <b>{result.label}</b>
    {result.coverage?.map(pass => <p key={`${pass.board}:${pass.keyword}:${pass.work_mode}`}>{pass.board} · {pass.keyword || 'Any keyword'} · {pass.work_mode} · {readable(pass.status)}. {pass.evidence}</p>)}
    {Object.entries(result.outputs).map(([branch, items]) => <details key={branch} open={items.some(item => Boolean(item.next_action))}>
      <summary>{readable(branch)} · {items.length}</summary>
      {items.map((item, index) => <div key={`${item.job?.listing_id ?? item.listing_id}-${index}`}>
        <p>{item.job?.title ?? item.title}{item.status ? ` · ${readable(item.status)}` : ''}{item.receipt ? ` · receipt ${item.receipt}` : ''}</p>
        {item.reasons?.map(reason => <p key={reason}>{reason}</p>)}
        {item.next_action && item.job && <p>{item.next_action} <code>{`${item.job.board}/${item.job.listing_id}`.toLowerCase()}</code></p>}
        <details><summary>Output data</summary><pre style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{JSON.stringify(item, null, 2)}</pre></details>
      </div>)}
    </details>)}
  </div>)}</>;
}

function RunDetails({run}: {run: Run}) {
  const state=run.state;
  return <section className="run-details" aria-label="Workflow run details"><div className="run-title"><h3>Workflow run · {run.status.replaceAll('_',' ')}</h3><code>{run.runId}</code></div>
  {state.application_agents && <ApplicationRunDetails results={state.application_agents}/>}
  {Object.entries(state.tasks ?? {}).map(([id, task]) => {
    const artifact = task as {label: string; artifact: string};
    return <div className="run-card" key={id}><b>{artifact.label}</b><p style={{whiteSpace: 'pre-line'}}>{artifact.artifact}</p></div>;
  })}{state.checkpoint_decisions?.map((decision: {node: string; choice: string; note: string}, index: number) =>
    <div key={index} className="run-card"><b>{readable(decision.node)} · {readable(decision.choice)}</b><p>{decision.note}</p></div>
  )}{state.outreach && <div className="run-card"><b>Outreach draft · {state.outreach.status}</b><p>{state.outreach.message}</p><small>Sandbox · {state.outreach.recipients?.length ?? 0} synthetic recipient(s) · delivery disabled · simulated incentive {state.outreach.simulatedReward} USD</small></div>}{state.policy_sources && <div className="run-card"><b>RAG evidence · {state.policy_sources.length} source(s)</b>{state.policy_sources.map((item: any, index: number) => <p key={`${item.title}-${index}`}><strong>{item.title}</strong> · {item.content}</p>)}</div>}{state.review_evaluation && <div className={`run-card ${state.review_evaluation.eligible ? 'positive' : 'pending'}`}><b>Review check · {state.review_evaluation.manual_review_required ? 'manual verification required' : state.review_evaluation.eligible ? 'eligible for human approval' : 'clarification required'}</b><p>{state.review_evaluation.reason}</p><small>Provider · {state.review_evaluation.provider ?? 'not available'} · confidence {state.review_evaluation.confidence}</small></div>}{state.approval && <div className="run-card"><b>Human gate · {state.approval.status}</b>{state.approval.actor && <small>Approved by {state.approval.actor} · basis: {state.approval.basis}</small>}</div>}{state.ledger && <div className="run-card positive"><b>Simulated ledger · {state.ledger.status}</b><p>{state.ledger.amount} {state.ledger.currency} · no external transfer</p><small>Approval basis · {state.ledger.approvalBasis}</small></div>}{state.balance && <div className="run-card"><b>Reward status lookup · {state.balance.status}</b><p>{state.balance.amount} {state.balance.currency}</p></div>}{state.clarification_draft && <div className="run-card"><b>Clarification reply draft</b><p>{state.clarification_draft}</p></div>}{state.status_reply_draft && <div className="run-card"><b>Conversation status reply draft</b><p>{state.status_reply_draft}</p></div>}{state.completion_reply_draft && <div className="run-card"><b>Completion reply draft</b><p>{state.completion_reply_draft}</p></div>}{state.follow_up && <div className="run-card"><b>Follow-up · {state.follow_up.status}</b><p>{state.follow_up.message}</p><small>Due · {state.follow_up.due_at} · simulated send only</small></div>}<div className="timeline"><b>Runtime node events</b><ol>{(state.events ?? []).map((event: any, index: number) => <li key={`${event.node}-${index}`}><code>{event.node}</code> · {event.status}{event.route && ` → ${event.route}`}</li>)}</ol></div><p className="safety-line">Provider safety report · outbound sent: {String(run.providerSafety?.outboundMessagesSent ?? false)} · external payments sent: {String(run.providerSafety?.externalPaymentsSent ?? false)}</p></section>;
}

function CaseActivity({selected}: {selected: CaseItem}) {
  return <section className="panel case-activity" aria-label="Case activity"><h2>{selected.worker_name} · Case activity</h2><p>{selected.id}</p>{selected.decision_reason && <p><b>Decision reason</b> · {selected.decision_reason}</p>}<ol>{selected.audit_events.map(event => <li key={event.id}><b>{readable(event.event_type.replaceAll('.', ' · '))}</b><span>{event.actor_id} · {new Date(event.created_at).toLocaleString()}</span>{typeof event.details.provider === 'string' && <span>Extraction provider · {event.details.provider}{typeof event.details.model === 'string' && event.details.model !== 'none' ? ` · ${event.details.model}` : ''}</span>}</li>)}</ol></section>;
}

function Metric({title, value, icon}: {title: string; value?: number; icon: React.ReactNode}) { return <article className="metric"><div className="metric-top"><span>{title}</span><i>{icon}</i></div><strong>{value ?? '—'}</strong></article>; }

const auth = createOpsBridgeAuth({url: import.meta.env.VITE_KEYCLOAK_URL, realm: 'opsbridge', clientId: 'opsbridge-operations', tenantFallback: 'demo-tenant'});
void auth.initialize().then(() => createRoot(document.getElementById('root')!).render(<App auth={auth}/>)).catch(error => { console.error('Identity provider could not be initialized.', error); document.getElementById('root')!.textContent = 'Sign-in service is unavailable.'; });
