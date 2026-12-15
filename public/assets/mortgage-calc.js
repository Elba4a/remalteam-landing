// Generic fixed-instalment estimate for /mortgage-calculator/. Runs in the browser only; nothing is sent anywhere.
(() => {
  const form = document.getElementById('calc');
  const wa = document.getElementById('calc-wa');
  const waHint = document.getElementById('calc-wa-hint');
  const error = document.getElementById('calc-error');
  const waBase = '/wa/site'; // counted Worker route; the office number lives in worker.js
  const waLabel = wa.textContent;
  // Internal estimate of the yearly cost of finance, in percent. Customers never see a
  // rate: it is not shown on the page and not sent in the WhatsApp message. The exact
  // figure comes from the office.
  const ESTIMATED_ANNUAL_RATE = 5;
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  // Limits come from each input's own min/max (the form is novalidate, so the browser
  // does not enforce them). `missing` is shown when a required field is empty or zero.
  const FIELDS = {
    salary: { unit: 'ريال', missing: 'اكتب صافي راتبك الشهري عشان نحسب لك.' },
    debts: { unit: 'ريال' },
    share: { unit: '٪', missing: 'اكتب النسبة من 1 إلى 100.' },
    years: { unit: 'سنة', missing: 'اكتب المدة من 1 إلى 30 سنة.' },
  };
  const notes = {}; // field name -> { text, invalid }

  // Value used in the sum (null = required and missing), plus the note for the field.
  const read = (name) => {
    const el = form.elements[name], field = FIELDS[name];
    const raw = el.value.trim(), v = parseFloat(raw), min = +el.min, max = +el.max;
    if (raw === '' || Number.isNaN(v) || (el.required && v <= 0)) {
      return el.required ? { value: null, note: { text: field.missing, invalid: true } } : { value: 0, note: null };
    }
    if (v > max) return { value: max, note: { text: `أعلى حد ${fmt(max)} ${field.unit}، وحسبنا لك على ${fmt(max)}.` } };
    if (v < min) return { value: min, note: { text: `أقل حد ${fmt(min)} ${field.unit}، وحسبنا لك على ${fmt(min)}.` } };
    return { value: v, note: null };
  };

  const showNote = (name) => {
    const el = form.elements[name], msg = document.getElementById(`calc-${name}-msg`), note = notes[name];
    msg.textContent = note ? note.text : '';
    msg.hidden = !note;
    msg.classList.toggle('calc-msg--error', Boolean(note && note.invalid));
    if (note && note.invalid) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  };

  const setSend = (href, label, hint) => {
    wa.textContent = label;
    if (href) {
      wa.href = href;
      wa.removeAttribute('aria-disabled');
    } else {
      wa.removeAttribute('href');
      wa.setAttribute('aria-disabled', 'true');
    }
    wa.classList.toggle('btn-disabled', !href);
    waHint.textContent = hint;
    waHint.hidden = !hint;
  };

  const message = (lines) => `${waBase}?text=${encodeURIComponent(lines.filter(Boolean).join('\n'))}`;

  // `changed` is the field being edited: only its note is refreshed, so a correction
  // note stays visible after the value is fixed on blur.
  const update = (changed) => {
    const values = {};
    for (const name of Object.keys(FIELDS)) {
      const { value, note } = read(name);
      values[name] = value;
      if (!changed || changed === name) {
        notes[name] = note;
        showNote(name);
      }
    }
    const { salary, debts, share, years } = values;
    const valid = salary !== null && share !== null && years !== null;
    const payment = valid ? salary * share / 100 - debts : 0;
    const n = valid ? years * 12 : 0, r = ESTIMATED_ANNUAL_RATE / 1200;
    // Present value of n equal monthly payments.
    const amount = payment > 0 && n > 0 ? (r ? payment * (1 - (1 + r) ** -n) / r : payment * n) : 0;
    const over = valid && payment <= 0;
    form.elements.payment.value = amount > 0 ? `${fmt(payment)} ريال` : '—';
    form.elements.amount.value = amount > 0 ? `${fmt(amount)} ريال` : '—';
    error.textContent = over ? 'التزاماتك الشهرية أعلى من النسبة اللي اخترتها من الراتب، فما يطلع قسط بهذي الأرقام. راسل المكتب على واتساب ونراجع حالتك معك.' : '';
    error.hidden = !over;

    if (!valid) {
      setSend('', waLabel, 'أكمل الحقول المطلوبة عشان ترسل النتيجة.');
      return;
    }
    const lines = [
      'السلام عليكم، جيتكم من الموقع',
      `الراتب: ${fmt(salary)}`,
      `الالتزامات: ${debts > 0 ? fmt(debts) : 'لا يوجد'}`,
      `المدة: ${years} سنة`,
    ];
    if (over) {
      setSend(message([...lines, 'الالتزامات أعلى من النسبة في الحاسبة، أبغى تراجعون حالتي.']), 'راسل المكتب على واتساب', '');
      return;
    }
    setSend(message([
      ...lines,
      `القسط التقريبي: ${fmt(payment)}`,
      `التمويل التقريبي: ${fmt(amount)}`,
      'أبغى أفضل حسبة مع مقارنة البنوك.',
    ]), waLabel, '');
  };

  form.addEventListener('input', (e) => update(e.target.name));
  // On leaving a field, write the corrected value back. Its note stays until the next edit.
  form.addEventListener('change', (e) => {
    const name = e.target.name;
    if (!FIELDS[name]) return;
    const { value, note } = read(name);
    if (note && !note.invalid) e.target.value = value;
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  update();
})();
