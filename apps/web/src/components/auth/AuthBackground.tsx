import './auth-background.css';

export function AuthBackground() {
  return <svg className="auth-background" viewBox="0 0 1440 960" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="authBgGradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0B1220"/><stop offset="1" stopColor="#1B2538"/></linearGradient>
      <radialGradient id="authBgGlow" cx="0.2" cy="0.85" r="0.6"><stop offset="0" stopColor="#FBBF24" stopOpacity=".28"/><stop offset="1" stopColor="#FBBF24" stopOpacity="0"/></radialGradient>
      <pattern id="authBgGrid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#9CA3AF" strokeOpacity=".08"/></pattern>
    </defs>
    <rect width="1440" height="960" fill="url(#authBgGradient)"/>
    <rect width="1440" height="960" fill="url(#authBgGrid)"/>
    <rect width="1440" height="960" fill="url(#authBgGlow)"/>
    <g transform="translate(1180 170)" opacity=".14"><g className="auth-spin" fill="none" stroke="#FBBF24"><circle r="110" strokeWidth="27" strokeDasharray="14 14"/><circle r="88" strokeWidth="3"/><circle r="36" strokeWidth="3"/></g></g>
    <g transform="translate(1320 330)" opacity=".12"><g className="auth-spin auth-spin-reverse" fill="none" stroke="#FBBF24"><circle r="64" strokeWidth="16" strokeDasharray="8 8"/><circle r="52" strokeWidth="3"/><circle r="21" strokeWidth="3"/></g></g>
    <g transform="translate(120 150)" opacity=".1"><g className="auth-spin" fill="none" stroke="#FBBF24"><circle r="80" strokeWidth="20" strokeDasharray="10 10"/><circle r="64" strokeWidth="3"/><circle r="26" strokeWidth="3"/></g></g>
    <path d="M0 960V800h60v-70h28v70h70V770l70-34v64l70-34v64l70-34v64l70-34v64h40V690h34v110h120v-90h30v90h80V760l60-30v70l60-30v70l60-30v70h80V700h30v100h120v-60h80v220z" fill="#0B1220" opacity=".9"/>
    <g className="auth-blink" fill="#FBBF24" opacity=".55"><rect x="104" y="760" width="10" height="14"/><rect x="248" y="764" width="10" height="14"/><rect x="520" y="740" width="10" height="14"/><rect x="760" y="770" width="10" height="14"/><rect x="1010" y="766" width="10" height="14"/></g>
    <rect x="0" y="926" width="1440" height="6" fill="#374151" opacity=".7"/>
    <g className="auth-belt" fill="#FBBF24" opacity=".75">{[-240, 0, 240, 480, 720, 960, 1200].map((x) => <rect key={x} x={x} y="898" width="40" height="28" rx="3"/>)}</g>
    <g opacity=".8"><rect x="606" y="912" width="108" height="14" rx="3" fill="#1F2937" stroke="#FBBF24" strokeWidth="2"/><rect x="644" y="840" width="32" height="74" rx="4" fill="#1F2937" stroke="#FBBF24" strokeWidth="2"/>
      <g className="auth-arm1"><rect x="649" y="700" width="22" height="146" rx="11" fill="#1F2937" stroke="#FBBF24" strokeWidth="2"/>
        <g className="auth-arm2"><rect x="650" y="689" width="142" height="22" rx="11" fill="#1F2937" stroke="#FBBF24" strokeWidth="2"/>
          <g className="auth-arm3"><rect x="786" y="682" width="14" height="36" rx="3" fill="#1F2937" stroke="#FBBF24" strokeWidth="2"/><path d="M800 684h22v6h-16v20h16v6h-22z" fill="#FBBF24"/></g><circle cx="792" cy="700" r="6" fill="#FBBF24"/></g><circle cx="660" cy="700" r="9" fill="#FBBF24"/></g>
      <circle cx="660" cy="840" r="11" fill="#FBBF24"/><circle cx="632" cy="919" r="3" fill="#4ADE80" className="auth-blink"/>
    </g>
  </svg>;
}
