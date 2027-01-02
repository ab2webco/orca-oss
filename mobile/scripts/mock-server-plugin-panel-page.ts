// The WhatsApp panel's case view in its phone layout, with made-up cases: a long board,
// and a tap opens the case as a fixed full-screen sheet that scrolls itself (ORCA-1840).
// Why the script runs in a function: top-level names such as `open` clash with the sandboxed frame's globals.
const CASES = [
  'Shipping date for order 18',
  'Invoice with the wrong name',
  'Return of a damaged box',
  'Price for ten units',
  'Change of delivery address',
  'Warranty for the blue model',
  'Payment link did not open',
  'Stock of the large size',
  'Meeting to review the quote',
  'Discount for a repeat client',
  'Missing item in the package',
  'Pickup at the store on Friday'
]

const MESSAGES = Array.from({ length: 18 }, (_, i) =>
  i % 2 === 0
    ? { who: 'Client Demo', own: false, text: `Message ${i + 1}: a question about the order.` }
    : { who: 'You', own: true, text: `Reply ${i + 1}: we are checking it and will write back.` }
)

const STYLE = `
body { margin: 0; padding: 12px; font: 14px/1.4 system-ui, sans-serif;
  background: var(--background); color: var(--foreground); }
h1 { margin: 0 0 10px; font-size: 15px; }
.board-list { border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden; }
.card { display: block; width: 100%; padding: 12px; border: 0; background: none; text-align: left;
  font: inherit; color: inherit; }
.card + .card { border-top: 1px solid var(--border); }
.card small { display: block; color: var(--muted-foreground); }
.board-detail { display: none; }
.board-detail.hoja { display: block; position: fixed; inset: 0; z-index: 30; height: 100%;
  overflow-y: auto; overscroll-behavior: contain; background: var(--card);
  padding: 0 16px calc(24px + env(safe-area-inset-bottom, 0px)); }
.det-head { display: flex; align-items: center; position: sticky; top: 0; margin: 0 -16px;
  padding: 12px 16px 8px; background: var(--card); border-bottom: 1px solid var(--border); }
.det-close { margin-left: auto; width: 40px; height: 40px; font-size: 22px; border: 0;
  background: none; color: var(--muted-foreground); }
body.con-hoja { overflow: hidden; }
.hilo-lista { margin: 12px 0 0; padding: 0; list-style: none; display: flex;
  flex-direction: column; gap: 8px; }
.hilo-msg { max-width: 92%; padding: 6px 10px; border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--muted) 60%, transparent); }
.hilo-msg.propio { align-self: flex-end;
  background: color-mix(in srgb, var(--primary) 10%, transparent); }
.hilo-quien { font-size: 11px; font-weight: 600; }
.det-acts { display: flex; gap: 8px; margin-top: 16px; }
.btn { height: 36px; padding: 0 14px; border-radius: var(--radius-md); font: inherit;
  border: 1px solid var(--border); background: none; color: var(--foreground); }
.btn.primary { background: var(--primary); color: var(--primary-foreground); border: 0; }
#done { margin: 10px 0 0; color: var(--muted-foreground); }
`

const SCRIPT = `
var cases = ${JSON.stringify(CASES)}
var messages = ${JSON.stringify(MESSAGES)}
var list = document.getElementById('list')
var sheet = document.getElementById('board-detail')
cases.forEach(function (title, i) {
  var card = document.createElement('button')
  card.className = 'card'
  card.innerHTML = '<strong></strong><small></small>'
  card.firstChild.textContent = title
  card.lastChild.textContent = 'Case ' + (i + 1) + ' · waiting for your decision'
  card.onclick = function () { open(title) }
  list.appendChild(card)
})
function open(title) {
  document.getElementById('det-title').textContent = title
  var thread = document.getElementById('thread')
  thread.textContent = ''
  messages.forEach(function (m) {
    var li = document.createElement('li')
    li.className = 'hilo-msg' + (m.own ? ' propio' : '')
    li.innerHTML = '<div class="hilo-quien"></div><div></div>'
    li.firstChild.textContent = m.who
    li.lastChild.textContent = m.text
    thread.appendChild(li)
  })
  document.getElementById('done').textContent = ''
  sheet.scrollTop = 0
  sheet.classList.add('hoja')
  document.body.classList.add('con-hoja')
}
document.querySelector('.det-close').onclick = function () {
  sheet.classList.remove('hoja')
  document.body.classList.remove('con-hoja')
}
document.querySelectorAll('.det-acts .btn').forEach(function (btn) {
  btn.onclick = function () {
    document.getElementById('done').textContent = btn.textContent + ': done'
  }
})
`

export const MOCK_PLUGIN_PANEL_HTML = `<style>${STYLE}</style>
<h1>Cases</h1>
<div id="list" class="board-list"></div>
<section id="board-detail" class="board-detail">
  <div class="det-head"><strong id="det-title"></strong>
    <button class="det-close" aria-label="Close">×</button></div>
  <ul id="thread" class="hilo-lista"></ul>
  <div class="det-acts">
    <button class="btn primary">Approve reply</button>
    <button class="btn">Dismiss</button>
  </div>
  <p id="done"></p>
</section>
<script>;(function () {${SCRIPT}})()</script>`
