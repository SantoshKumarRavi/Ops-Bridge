export function recruitingGraph() {
  const stages = [
    ['draft_job', 'workflow_task', 'Job description agent', '{title}\nOwn workflow reporting, document operational findings, and collaborate with product and support.'],
    ['review_job', 'human_checkpoint', 'Approve job description'],
    ['publish_job', 'workflow_task', 'Publishing agent', 'Prepare a simulated job-board listing for {title}.'],
    ['monitor', 'workflow_task', 'Posting monitor', '{views} synthetic views and {applications} synthetic applications. Review whether the wording and channels reach the intended audience.'],
    ['review_metrics', 'human_checkpoint', 'Review reach and applicant activity'],
    ['revise_job', 'workflow_task', 'Job revision agent', 'Suggested title: {title} – Workflow and Reporting. Revised description: clarify the reporting responsibilities and include a sample project.'],
    ['review_revision', 'human_checkpoint', 'Approve revised posting'],
    ['republish', 'workflow_task', 'Republishing agent', 'Prepare a revised listing draft using the approved wording.'],
    ['applicant_packet', 'workflow_task', 'Applicant intake agent', 'Prepare the synthetic applicant packet and a checklist for the recruiter to complete.'],
    ['review_applicants', 'human_checkpoint', 'Recruiter selects an interview candidate'],
    ['interview', 'workflow_task', 'Interview coordination agent', 'Draft an interview agenda and an invitation for the recruiter-selected synthetic candidate.'],
    ['review_interview', 'human_checkpoint', 'Record interview decision'],
    ['offer', 'workflow_task', 'Offer drafting agent', 'Draft an offer for the recruiter-selected synthetic candidate. Confirm the title, compensation and start date before approval.'],
    ['review_offer', 'human_checkpoint', 'Approve offer draft'],
    ['complete', 'workflow_task', 'Offer handoff agent', 'Record the approved synthetic offer draft for recruiter handoff.'],
    ['wait', 'approval_wait', 'Wait for recruiter'],
  ];
  const nodes = stages.map(([id, type, label, template], index) => ({
    id, type, label, settings: template ? {template, mode: ['draft_job', 'revise_job', 'interview', 'offer'].includes(id) ? 'assistant' : 'template'} : {},
    position: {x: 35 + (index % 4) * 305, y: 35 + Math.floor(index / 4) * 185},
  }));
  const edge = (source: string, target: string, sourceHandle = 'default') => ({source, target, sourceHandle});
  return {
    name: 'Synthetic recruiting lifecycle',
    nodes,
    edges: [
      edge('draft_job', 'review_job'), edge('review_job', 'publish_job', 'approved'),
      edge('publish_job', 'monitor'), edge('monitor', 'review_metrics'),
      edge('review_metrics', 'applicant_packet', 'approved'), edge('review_metrics', 'revise_job', 'revise'),
      edge('revise_job', 'review_revision'), edge('review_revision', 'republish', 'approved'),
      edge('republish', 'applicant_packet'), edge('applicant_packet', 'review_applicants'),
      edge('review_applicants', 'interview', 'approved'), edge('interview', 'review_interview'),
      edge('review_interview', 'offer', 'approved'), edge('offer', 'review_offer'),
      edge('review_offer', 'complete', 'approved'),
      ...nodes.filter(node => node.type === 'human_checkpoint').map(node => edge(node.id, 'wait', 'pending')),
    ],
  };
}
