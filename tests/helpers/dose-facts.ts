/**
 * Each dose card's dosage line as it reads: its facts joined by the dots CSS draws between them,
 * such as "0.5% · 2 drops". A changed amount is marked "(changed)" after it, for its darker text.
 */
export function doseFacts(list: HTMLElement) {
  return [...list.querySelectorAll('[data-slot=item-description]')].map((line) =>
    [...(line.firstElementChild?.children ?? [])]
      .map((fact) =>
        fact.classList.contains('font-extrabold')
          ? `${fact.textContent} (changed)`
          : fact.textContent,
      )
      .join(' · ')
      .replace(/\s/g, ' '),
  )
}
