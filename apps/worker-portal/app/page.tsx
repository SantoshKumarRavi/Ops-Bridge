'use client';

import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { createOpsBridgeAuth, type OpsBridgeAuth } from '../../../packages/auth-client/src/index';
import { createOpsBridgeClient, type OnboardingCase } from '@opsbridge/api-client';

const authClient = createOpsBridgeAuth({url: process.env.NEXT_PUBLIC_KEYCLOAK_URL, realm: 'opsbridge', clientId: 'opsbridge-portal', tenantFallback: 'demo-tenant'});

const statusLabel: Record<OnboardingCase['status'], string> = {
  submitted: 'Submitted', processing: 'Processing documents', review_required: 'Waiting for human review',
  ready: 'Ready for human review', approved: 'Approved', rejected: 'Rejected', changes_requested: 'Changes requested',
};

export default function Home() {
  const [auth, setAuth] = useState<OpsBridgeAuth | null>(null);
  const [message, setMessage] = useState('');
  const [caseId, setCaseId] = useState('');
  const [tracking, setTracking] = useState(false);
  const [record, setRecord] = useState<OnboardingCase>();
  const [trackingError, setTrackingError] = useState(false);
  const [busy, setBusy] = useState(false);
  const api = useMemo(() => createOpsBridgeClient({
    baseUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080/api/v1',
    getHeaders: () => auth?.headers() ?? {'X-Tenant-Id': 'demo-tenant'},
  }), [auth]);

  useEffect(() => {
    void authClient.initialize().then(() => setAuth(authClient)).catch(() => setMessage('Sign-in service is unavailable.'));
  }, []);

  useEffect(() => {
    if (!tracking || !caseId) return;
    let active = true;
    let timer: number;
    const refresh = async () => {
      try {
        if (!document.hidden) {
          const result = await api.getCase(caseId);
          if (active) { setRecord(result); setTrackingError(false); }
          if (result.status === 'approved' || result.status === 'rejected') return;
        }
      } catch {
        if (active) setTrackingError(true);
      }
      if (active) timer = window.setTimeout(refresh, 5000);
    };
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api, caseId, tracking]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      const item = await api.createCase({
        workerName: String(data.get('name') ?? ''), email: String(data.get('email') ?? ''),
        phone: String(data.get('phone') ?? ''), role: String(data.get('role') ?? ''), country: String(data.get('country') ?? 'IN'),
      });
      setCaseId(item.id);
      setMessage(`Application received. Reference: ${item.id}`);
      form.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not submit right now.');
    } finally {
      setBusy(false);
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    if (!(file instanceof File)) { setMessage('Choose a document file to upload.'); return; }
    setBusy(true);
    try {
      const result = await api.uploadDocument(caseId, file, file.name, String(data.get('documentType') ?? 'identity'));
      setMessage(`Document queued for processing. Status: ${result.status}`);
      setTracking(true);
      form.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not upload this document.');
    } finally {
      setBusy(false);
    }
  }

  const finished = record?.status === 'approved' || record?.status === 'rejected';

  return <main>
    <div className="top"><b><i>O</i> OpsBridge</b><span>{auth?.enabled ? auth.displayName : 'Secure onboarding'}</span></div>
    <section className="card">
      {process.env.NEXT_PUBLIC_API_URL === '/api/v1' && <p><strong>Portfolio demo · Synthetic data only.</strong> Use a fictional name, an @example.invalid email and a plain text sample under 64 KB. <a href="/review/">Open review queue</a></p>}
      <div className="step">{caseId ? 'VERIFICATION DOCUMENTS' : 'YOUR DETAILS'}</div>
      <h1>{finished ? 'Your application was reviewed.' : caseId ? 'Add your verification document.' : 'Let’s get you ready to work.'}</h1>
      <p>{finished ? 'Your reviewer has recorded a decision.' : caseId ? (process.env.NEXT_PUBLIC_API_URL === '/api/v1' ? 'Upload a synthetic .txt document for review.' : 'Upload a PDF, PNG, JPEG, or text file. A human reviewer will check the extracted information.') : 'Share your details to start onboarding. You can upload verification documents in the next step.'}{caseId && <><br/><b>Case reference: {caseId}</b></>}</p>
      {!auth && !message && <div className="message">Connecting to the secure sign-in service…</div>}
      {auth && !caseId && <form onSubmit={submit}>
        <label>Full name<input name="name" required autoComplete="name" placeholder="e.g. Ananya Rao"/></label>
        <div className="row"><label>Email address<input name="email" required type="email" autoComplete="email" placeholder="you@example.com"/></label><label>Phone number<input name="phone" type="tel" autoComplete="tel" placeholder="+91"/></label></div>
        <div className="row"><label>Role<input name="role" required placeholder="Role you are joining"/></label><label>Country<select name="country" defaultValue="IN"><option value="IN">India</option><option value="US">United States</option><option value="GB">United Kingdom</option><option value="OTHER">Other</option></select></label></div>
        <button disabled={busy}>{busy ? 'Saving…' : 'Save and continue'} <span>→</span></button>
      </form>}
      {auth && caseId && !finished && <form onSubmit={upload} encType="multipart/form-data">
        <label>Document type<select name="documentType" defaultValue="identity"><option value="identity">Identity proof</option><option value="address">Address proof</option><option value="work_eligibility">Work eligibility</option><option value="other">Other</option></select></label>
        <label>Choose document<input name="file" type="file" accept={process.env.NEXT_PUBLIC_API_URL === '/api/v1' ? '.txt' : '.pdf,.png,.jpg,.jpeg,.txt'} required/></label>
        <button disabled={busy}>{busy ? 'Uploading…' : 'Upload for secure review'} <span>→</span></button>
      </form>}
      {message && <div className="message" role="status">{message}{record && <div>Case status · <b>{statusLabel[record.status]}</b></div>}{trackingError && <div>Could not refresh status. Retrying…</div>}</div>}
      {record?.documents.length ? <ul className="document-progress">{record.documents.map(document => <li key={document.id}><b>{document.original_name}</b> · {document.status.replaceAll('_', ' ')}</li>)}</ul> : null}
      {auth?.enabled && <button className="signout" onClick={() => void auth.logout()}>Sign out</button>}
      <small className="privacy">Your information is used only for onboarding and is visible to your organization’s authorized team. Use synthetic data in this portfolio deployment.</small>
    </section>
    <footer>Need help? Contact your hiring team</footer>
  </main>;
}
