// Medicard payment estimator (financing page).
// Follows the method behind ifinancecanada.com/medicard-calculator as of December 2026:
// 6% administration fee added to the amount, daily simple interest, first payment
// five business days out, then monthly. If iFinance changes its rates or fee, update
// the numbers here and the rate options in pages/financing.html.
(function () {
  const MIN = 500;
  const MAX = 50000;
  const FEE_PERCENT = 6;
  const TERM_MINIMUMS = { 72: 3000, 84: 10000 };

  const cents = x => Math.round(100 * (x + 1e-9)) / 100;
  const dayNumber = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);

  function paymentDates(today, count) {
    const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    for (let left = 5; left > 0;) {
      first.setDate(first.getDate() + 1);
      if (first.getDay() % 6) left--; // skip Saturday and Sunday
    }
    return Array.from({ length: count }, (_, i) => {
      const date = new Date(first.getFullYear(), first.getMonth() + i, 1);
      const monthLength = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(first.getDate(), monthLength));
      return date;
    });
  }

  // What the final payment would have to be if every earlier payment were `payment`.
  function finalPayment(principal, rate, start, dates, payment) {
    const daily = rate / 100 / 365;
    let owing = principal;
    let interest = 0;
    let previous = start;
    for (let i = 0; i < dates.length - 1; i++) {
      interest += cents(owing * daily * (dayNumber(dates[i]) - dayNumber(previous)));
      let left = payment;
      const toInterest = Math.min(interest, left);
      interest -= toInterest;
      left -= toInterest;
      const toPrincipal = Math.min(owing, left);
      owing -= toPrincipal;
      left -= toPrincipal;
      if (left > 0) owing -= left;
      previous = dates[i];
    }
    const lastInterest = cents(owing * daily * (dayNumber(dates[dates.length - 1]) - dayNumber(previous)));
    return cents(owing + interest + lastInterest);
  }

  function estimate(amount, rate, term, today) {
    const fee = cents(FEE_PERCENT * amount / 100);
    const principal = cents(amount + fee);
    const dates = paymentDates(today, term);
    const monthlyRate = rate / 100 / 12;

    // start from the standard loan formula, then nudge until the last payment lines up
    let payment = cents(principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -term)));
    let best = null;
    const tried = new Set();
    for (let i = 0; i < 100; i++) {
      const last = finalPayment(principal, rate, today, dates, payment);
      if (payment >= last && last > 0) best = payment;
      if (tried.has(payment)) break;
      tried.add(payment);
      if (last > 0 && last <= payment && Math.abs(last - payment) < 1.8 * term / 100) break;
      const step = cents((last - payment) / term * 0.5) || 0.01;
      payment = cents(payment + step);
    }
    const monthly = best !== null ? best : payment;
    const total = cents((term - 1) * monthly + finalPayment(principal, rate, today, dates, monthly));
    return { monthly, total, fee };
  }

  if (typeof module !== 'undefined') module.exports = { estimate };
  if (typeof document === 'undefined') return;

  const form = document.getElementById('calc-form');
  if (!form) return;

  const amountInput = document.getElementById('calc-amount');
  const termSelect = document.getElementById('calc-term');
  const figure = document.getElementById('calc-monthly');
  const detail = document.getElementById('calc-detail');
  const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' });
  const whole = n => '$' + n.toLocaleString('en-CA');

  function show(big, small, isMessage) {
    figure.textContent = big;
    figure.classList.toggle('is-message', !!isMessage);
    detail.textContent = small;
  }

  function update() {
    const amount = parseFloat(amountInput.value) || 0;
    const term = parseInt(termSelect.value, 10);
    const checked = form.querySelector('input[name="calc-rate"]:checked');
    const minimum = TERM_MINIMUMS[term] || MIN;

    if (amount < MIN || amount > MAX) {
      return show('—', `Enter an amount between ${whole(MIN)} and ${whole(MAX)}.`);
    }
    if (amount < minimum) {
      return show('—', `${term}-month terms are only available for ${whole(minimum)} or more. Try a shorter term.`);
    }
    if (checked.value === 'unsure') {
      return show('Let’s talk', 'Not sure of your rating? Ask us, or apply with iFinance to see the rate you qualify for.', true);
    }

    const rate = parseFloat(checked.value);
    const result = estimate(amount, rate, term, new Date());
    show(
      money.format(result.monthly),
      `${term} monthly payments at ${rate.toFixed(2)}% interest. About ${money.format(result.total)} repaid in total, including an estimated ${money.format(result.fee)} administration fee.`
    );
  }

  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.addEventListener('submit', e => e.preventDefault());
  update();
})();
