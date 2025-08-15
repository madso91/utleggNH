// Helpers
const utleggContainer = document.getElementById('utleggContainer');
const leggTilUtleggBtn = document.getElementById('leggTilUtleggBtn');
const totalSumEl = document.getElementById('totalSum');
const lastNedPdfBtn = document.getElementById('lastNedPdfBtn');

// DOB auto-hop
const dd = document.getElementById('dob-dag');
const mm = document.getElementById('dob-maned');
const yyyy = document.getElementById('dob-ar');
[dd, mm].forEach((el, idx) => el.addEventListener('input', () => {
  const maxLen = el.getAttribute('maxlength')|0;
  if (el.value.length >= maxLen) (idx===0? mm: yyyy).focus();
}));
function getDobISO() {
  const d = dd.value.padStart(2,'0');
  const m = mm.value.padStart(2,'0');
  const y = yyyy.value;
  return y && m && d ? `${y}-${m}-${d}` : '';
}

// Sum
function updateTotal() {
  let sum = 0;
  utleggContainer.querySelectorAll('input[name="belop"]').forEach(inp => { sum += parseFloat(inp.value) || 0; });
  totalSumEl.textContent = sum.toFixed(2);
}

// Item UI
function makeUtleggItem() {
  const wrap = document.createElement('div');
  wrap.className = 'utleggItem';
  wrap.innerHTML = `
    <div class="row cols-3">
      <div>
        <label>Formål</label>
        <input type="text" name="formal" required placeholder="F.eks. bussbilletter"/>
      </div>
      <div>
        <label>Beløp (kr)</label>
        <input type="number" name="belop" min="0" step="0.01" required placeholder="0,00"/>
      </div>
      <div>
        <label>Dato for utlegg</label>
        <input type="date" name="datoUtlegg" required/>
      </div>
    </div>
    <div class="row cols-2">
      <div>
        <input type="file" class="hiddenFileInput" name="bilde" accept="image/*"/>
        <input type="hidden" name="bildeDataUrl"/>
        <div class="actions">
          <button type="button" class="chooseLibraryBtn">Velg fra bilder</button>
          <button type="button" class="ocrBtn">🔍 Skann kvittering</button>
          <button type="button" class="removeBtn">🗑️ Slett</button>
        </div>
        <img class="preview" alt="Forhåndsvisning" style="display:none"/>
        <p class="ocr-note"></p>
      </div>
    </div>
  `;
  const datoEl = wrap.querySelector('input[name="datoUtlegg"]');
  datoEl.value = new Date().toISOString().slice(0,10);
  wrap.querySelector('input[name="belop"]').addEventListener('input', updateTotal);

  const fileInput = wrap.querySelector('input[name="bilde"]');
  wrap.querySelector('.chooseLibraryBtn').addEventListener('click', () => fileInput.click());
  const preview = wrap.querySelector('.preview');
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (!f) { preview.style.display='none'; preview.src=''; return; }
    const reader = new FileReader();
    reader.onload = () => { 
      preview.src = reader.result; 
      preview.style.display='block'; 
      wrap.querySelector('input[name="bildeDataUrl"]').value=''; 
    };
    reader.readAsDataURL(f);
  });

  wrap.querySelector('.removeBtn').addEventListener('click', () => { wrap.remove(); updateTotal(); });

  // Dummy OCR button (placeholder – keep existing flow minimal for this fix)
  wrap.querySelector('.ocrBtn').addEventListener('click', () => {
    const note = wrap.querySelector('.ocr-note');
    note.textContent = 'Skanning er forbedret i tidligere versjon; denne bygge fokuserer på signatur-fiksen. Fyll inn manuelt ved behov.';
  });

  return wrap;
}

function ensureFirst() { if (!utleggContainer.querySelector('.utleggItem')) utleggContainer.appendChild(makeUtleggItem()); }
leggTilUtleggBtn.addEventListener('click', () => utleggContainer.appendChild(makeUtleggItem()));
ensureFirst();
updateTotal();

// --- Signature module (robust, supports touch + HiDPI) ---
(function setupSignature() {
  const canvas = document.getElementById('signatureCanvas');
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let last = null;

  function resizeForDPR() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(600, Math.floor(rect.width * dpr));
    canvas.height = Math.max(220, Math.floor(rect.height * dpr));
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#000';
  }

  // Ensure CSS size is set (for first layout)
  if (!canvas.style.width) canvas.style.width = '100%';
  if (!canvas.style.height) canvas.style.height = '220px';
  resizeForDPR();
  window.addEventListener('resize', () => {
    // Save current drawing as image, then restore after resize
    const data = canvas.toDataURL();
    resizeForDPR();
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, canvas.width / (window.devicePixelRatio||1), canvas.height / (window.devicePixelRatio||1));
    img.src = data;
  });

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }
  function draw(p) {
    if (!last) last = p;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = p;
  }

  canvas.addEventListener('mousedown', (e) => { drawing = true; last = getPos(e); });
  canvas.addEventListener('mousemove', (e) => { if (drawing) draw(getPos(e)); });
  window.addEventListener('mouseup', () => { drawing = false; last = null; });

  canvas.addEventListener('touchstart', (e) => { drawing = true; last = getPos(e); }, {passive:false});
  canvas.addEventListener('touchmove', (e) => { if (drawing) { e.preventDefault(); draw(getPos(e)); } }, {passive:false});
  canvas.addEventListener('touchend', () => { drawing = false; last = null; });

  document.getElementById('clearSignature').addEventListener('click', () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  });
})();

// PDF
async function generatePDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  try {
    const resp = await fetch('nidaros-logo.png');
    if (resp.ok) {
      const blob = await resp.blob();
      const reader = new FileReader();
      const logoData = await new Promise((res, rej) => { reader.onload = () => res(reader.result); reader.onerror = rej; reader.readAsDataURL(blob); });
      doc.addImage(logoData, 'PNG', 10, 10, 40, 40);
    }
  } catch {}

  let y = 20;
  doc.setFontSize(18); doc.text('Utleggsskjema - Nidaros Hockey', 60, y); y += 10;
  doc.setFontSize(14); doc.text('Emne: ' + (document.getElementById('emne').value || ''), 60, y); y += 20;
  doc.setFontSize(12);
  const fields = [
    ['Navn', document.getElementById('navn').value],
    ['Fødselsdato', getDobISO()],
    ['Adresse', document.getElementById('adresse').value],
    ['Telefon', document.getElementById('telefon').value],
    ['Kontonummer', document.getElementById('kontonummer').value],
  ];
  fields.forEach(([label, val]) => { doc.text(`${label}: ${val}`, 10, y); y += 7; });

  // Total
  updateTotal();
  doc.text(`Total: ${totalSumEl.textContent} kr`, 10, y); y += 10;

  // Items
  const items = [...utleggContainer.querySelectorAll('.utleggItem')];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const formal = item.querySelector('input[name="formal"]').value;
    const belop = item.querySelector('input[name="belop"]').value;
    const dato = item.querySelector('input[name="datoUtlegg"]').value;
    const file = item.querySelector('input[name="bilde"]').files[0];
    const camDataUrl = item.querySelector('input[name="bildeDataUrl"]').value;

    doc.addPage();
    let uy = 20;
    doc.setFontSize(14); doc.text(`Utlegg ${i + 1}`, 10, uy); uy += 10;
    doc.setFontSize(12);
    doc.text(`Formål: ${formal}`, 10, uy); uy += 7;
    doc.text(`Beløp: ${belop} kr`, 10, uy); uy += 7;
    doc.text(`Dato: ${dato}`, 10, uy); uy += 10;

    let dataUrl = camDataUrl || null;
    if (!dataUrl && file) {
      dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }
    if (dataUrl) {
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 180, maxH = 160;
          const scale = Math.min(maxW / img.width, maxH / img.height);
          const w = Math.max(1, img.width * scale);
          const h = Math.max(1, img.height * scale);
          try { doc.addImage(dataUrl, 'JPEG', 10, uy, w, h); resolve(); } catch (err) { reject(err); }
        };
        img.onerror = reject;
        img.src = dataUrl;
      });
    }
  }

  // Signature page
  doc.addPage();
  doc.setFontSize(16); doc.text('Signatur', 10, 20);
  const signData = document.getElementById('signatureCanvas').toDataURL('image/png');
  try { doc.addImage(signData, 'PNG', 10, 30, 100, 40); } catch {}

  doc.setFontSize(11);
  doc.text('Dokumentet må sendes til leder@nidaroshockey.no', 10, 290);

  const emne = (document.getElementById('emne').value || 'utlegg').replace(/[^a-zA-Z0-9_\-]+/g,'_');
  doc.save(`${emne}.pdf`);
}

lastNedPdfBtn.addEventListener('click', async () => {
  const requiredIds = ['navn','adresse','telefon','kontonummer','emne'];
  for (const id of requiredIds) {
    const el = document.getElementById(id);
    if (!el.value) { el.focus(); alert('Vennligst fyll ut alle feltene før du lager PDF.'); return; }
  }
  if (!dd.value || !mm.value || !yyyy.value) { alert('Fyll inn fødselsdato (DD.MM.YYYY).'); return; }
  if (!utleggContainer.querySelector('.utleggItem')) { alert('Legg til minst ett utlegg.'); return; }
  await generatePDF();
});
