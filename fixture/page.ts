/**
 * HTML for the synthetic invitations page. All three variants render the same
 * markup, the same button and the same confirmation text. Only the client
 * script differs, which is exactly the kind of change ClickDelta is built to see.
 */
export type Variant = 'initial' | 'defective' | 'fixed';

export const VARIANTS: readonly Variant[] = ['initial', 'defective', 'fixed'];

const shared = `
  const form = document.getElementById('invite-form');
  const email = document.getElementById('email');
  const status = document.getElementById('status');
  const list = document.getElementById('recent');

  async function loadRecent() {
    const res = await fetch('/api/invites/recent');
    const data = await res.json();
    list.textContent = data.count + ' pending invitation(s)';
  }

  async function sendInvite() {
    const res = await fetch('/api/invites', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: email.value })
    });
    return res.ok;
  }
`;

const scripts: Record<Variant, string> = {
  // One listener, one POST, one refresh of the list.
  initial: `${shared}
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (await sendInvite()) {
      status.textContent = 'Invitation sent';
      await loadRecent();
    }
  });
  loadRecent();
  `,
  // Regression: the form is "re-rendered" three times and each render binds
  // another submit listener. Three POSTs leave on one click, and each listener
  // refreshes the list. The screen still shows a single "Invitation sent".
  defective: `${shared}
  function render() {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (await sendInvite()) {
        status.textContent = 'Invitation sent';
        await loadRecent();
      }
    });
  }
  render();
  render();
  render();
  loadRecent();
  `,
  // Fix: renders can repeat, but the listener is bound once and the button is
  // disabled while the request is in flight.
  fixed: `${shared}
  let bound = false;
  let busy = false;
  const button = document.getElementById('send');
  function render() {
    if (bound) return;
    bound = true;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      button.disabled = true;
      try {
        if (await sendInvite()) {
          status.textContent = 'Invitation sent';
          await loadRecent();
        }
      } finally {
        busy = false;
        button.disabled = false;
      }
    });
  }
  render();
  render();
  render();
  loadRecent();
  `
};

export function renderPage(variant: Variant): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Team invitations</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 3rem auto; }
    label, input, button { display: block; margin: .5rem 0; font-size: 1rem; }
    input { padding: .4rem; width: 100%; }
    button { padding: .5rem 1rem; }
    #status { min-height: 1.5rem; color: #0a6b2d; font-weight: 600; }
  </style>
</head>
<body>
  <h1>Invite a teammate</h1>
  <form id="invite-form">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" value="ana@example.test">
    <button id="send" type="submit">Send invite</button>
  </form>
  <div id="status" role="status" aria-live="polite"></div>
  <p id="recent"></p>
  <script>${scripts[variant]}</script>
</body>
</html>`;
}
