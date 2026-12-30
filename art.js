// Spot illustrations for the science, heritage and space columns.
function planet() {
  return `<g transform="rotate(-28 80 60)"><circle cx="78" cy="61" r="44" fill="url(#h0)"/><path fill="var(--paper)" d="M40 38Q62 31 78 48T120 47Q104 14 78 17T40 38"/>
 <path d="M38 50Q63 44 82 59T121 53M45 31Q75 25 88 38T115 41M55 24Q77 18 89 30T109 32M37 74Q54 69 69 80T120 75M38 80Q51 74 69 85T115 84M56 94Q65 99 94 100"/>
 <circle cx="78" cy="61" r="44"/><ellipse cx="80" cy="61" rx="77" ry="11" stroke="var(--red)"/><ellipse cx="72" cy="45" rx="8" ry="4" fill="var(--red)"/><circle cx="139" cy="26" r="7" fill="url(#h0)"/><circle cx="18" cy="88" r="4" fill="currentColor"/></g>`
}
function taj() {
  const spire = (x) =>
    `<g transform="translate(${x} 0)"><path fill="url(#h1)" d="M-5 102L-3 44H3L5 102ZM-4 37Q-5 33 0 28Q5 33 4 37Z"/><path d="M0 28V23M-4 37H4V44H-4ZM-6 43H6M-5 60H5M-6 82H6"/></g>`
  const arch = (x, y) => `<path d="M${x} ${y}v-9l5-5 5 5v9Z" fill="url(#h1)"/>`
  return `<circle cx="103" cy="48" r="34" fill="var(--red)" stroke="none"/>${spire(14)}${spire(146)}
 <g fill="var(--paper)"><path d="M5 102H155V108H5ZM29 102V67H131V102ZM53 102V57H107V102ZM60 57C39 31 78 28 80 13C82 28 121 31 100 57Z"/>
 <path d="M60 57C54 40 74 29 80 13C86 29 106 40 100 57L93 57C100 43 83 27 80 13V6M56 53H104M64 102V80Q64 74 80 65Q96 74 96 80V102Z" fill="url(#h1)"/>
 <path d="M30 67V57H49V67M31 57Q28 51 40 45Q52 51 48 57ZM40 45V39M111 67V57H130V67M112 57Q109 51 121 45Q133 51 129 57ZM121 45V39"/>
 ${[34, 111].map((x) => arch(x, 84) + arch(x, 101)).join('')}</g><path d="M15 112H128M50 116H106"/>`
}
function telescope() {
  const panel = (x) =>
    `<g transform="translate(${x} 0)"><path fill="url(#h2)" d="M0 22H29V100H0Z"/><path d="M0 41H29M0 61H29M0 81H29M14 22V100"/></g>`
  return `<path d="M11 30H23M17 24V36M124 83H138M131 76V90M29 89H37M33 85V93"/><g transform="rotate(34 80 60)"><path d="M29 61H138" stroke-width="4"/>${panel(13)}${panel(119)}
 <path d="M55 35H104V87H55Z" fill="url(#h2)"/><path d="M60 35V18H99V35ZM65 87V99H96V87" fill="var(--paper)"/><ellipse cx="79" cy="18" rx="19" ry="6" fill="currentColor"/>
 <path d="M54 39H105M54 82H105M63 99H98M79 99V116"/><path d="M56 51H103V70H56Z" stroke="none" fill="var(--red)"/><ellipse cx="80" cy="60" rx="9" ry="4" transform="rotate(-18 80 60)" stroke="var(--paper)" /></g>`
}
export function art(i) {
  return `<svg aria-hidden="true" class="art" viewBox="0 0 160 122" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><defs><pattern id="h${i}" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V4" stroke-width="2.5"/></pattern></defs>${[planet, taj, telescope][i]()}</svg>`
}
