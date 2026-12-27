"use strict";

// Runs in an isolated world. Only interact with year controls on the recap site.
// A requested URL alone cannot tell us which season the SPA rendered.
async function selectRecapYear(year, current, allowSelection) {
  if (!["https://yearin.lol", "https://www.yearin.lol"].includes(location.origin)) return false;
  const label = String(year);
  const visible = node => node.getClientRects().length > 0;
  const text = node => node.textContent.trim();
  const pause = () => new Promise(resolve => setTimeout(resolve, 200));
  let attempted = !allowSelection;
  let changedSelect;
  let sawYear = false;
  for (let i = 0; i < 30; i++) {
    const controls = [...document.querySelectorAll("button, a[href], [role=tab], [role=option]")]
      .filter(node => visible(node) && /^20\d{2}$/.test(text(node)));
    const active = controls.find(node => node.matches(
      '[aria-selected=true], [aria-pressed=true], [aria-current=page], [aria-current=true], [data-state=active], .active, .selected'
    ));
    const select = [...document.querySelectorAll("select")].find(node =>
      visible(node) && [...node.options].filter(option => /^20\d{2}$/.test(text(option))).length >= 2
    );
    const heading = [...document.querySelectorAll("h1,h2,[role=heading]")].find(node =>
      visible(node) && /recap|year in (?:lol|league)|yearin\.lol/i.test(text(node)) && /\b20\d{2}\b/.test(text(node))
    );
    const displayed = heading && text(heading).match(/\b20\d{2}\b/)[0];
    const selected = active ? text(active) : select?.selectedOptions[0]?.textContent.trim();
    if (displayed || selected || controls.length) sawYear = true;
    // Assigning selectedIndex ourselves isn't evidence that the site responded.
    if ((selected || displayed) === label && (!displayed || displayed === label) &&
        (!changedSelect || changedSelect !== select || displayed === label || active)) return true;

    if (!attempted && selected !== label) {
      const option = select && [...select.options].find(item => text(item) === label && !item.disabled);
      const target = controls.find(node => text(node) === label && !node.disabled);
      if (option) {
        attempted = true;
        changedSelect = select;
        select.selectedIndex = option.index;
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (target && controls.length >= 2 && (!target.href || target.origin === location.origin && target.protocol === "https:")) {
        attempted = true;
        target.click();
      }
    }
    // The default profile may have no year picker at all.
    if (year === current && !sawYear && i >= 5) return true;
    await pause();
  }
  return false;
}

module.exports = { selectRecapYear };
