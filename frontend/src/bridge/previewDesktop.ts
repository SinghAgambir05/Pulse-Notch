// Dev/test stand-in for the desktop behind the notch. The mock bridge sends it as the "backdrop"
// capture and App paints it as the page background, so glass refracts exactly what's "behind".
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="none">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f5f73"/><stop offset=".55" stop-color="#182437"/><stop offset="1" stop-color="#4a2a2f"/></linearGradient>
<radialGradient id="sun" cx=".62" cy=".18" r=".22"><stop offset="0" stop-color="#ffd59a" stop-opacity=".95"/><stop offset="1" stop-color="#ffd59a" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1600" height="900" fill="url(#sky)"/><rect width="1600" height="900" fill="url(#sun)"/>
<path d="M0 520 C260 430 520 600 820 500 S1350 420 1600 520 V900 H0Z" fill="#0e1622" opacity=".85"/>
<g opacity=".9"><rect x="420" y="70" width="760" height="420" rx="10" fill="#f2f4f7"/><rect x="420" y="70" width="760" height="38" rx="10" fill="#dfe3ea"/>
<circle cx="446" cy="89" r="6" fill="#ff6159"/><circle cx="466" cy="89" r="6" fill="#ffbd2e"/><circle cx="486" cy="89" r="6" fill="#28c941"/>
<rect x="460" y="140" width="420" height="18" rx="4" fill="#9aa4b4"/><rect x="460" y="176" width="620" height="12" rx="4" fill="#c4cad4"/><rect x="460" y="200" width="560" height="12" rx="4" fill="#c4cad4"/></g>
</svg>`;
export const PREVIEW_DESKTOP = "data:image/svg+xml;utf8," + encodeURIComponent(svg);
