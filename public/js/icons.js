(function (global) {
  'use strict';

  // 42 selectable esports team icons (15 Animals, 12 Birds, 15 Other)
  // Rendered locally via crisp inline SVG — zero external dependencies or CDNs.
  const ICONS = [
    // Animals (15)
    { id: 'lion', label: 'Lion', category: 'Animals', color: '#F59E0B', svg: '<circle cx="32" cy="34" r="20" fill="#D97706"/><circle cx="32" cy="34" r="14" fill="#FBBF24"/><circle cx="26" cy="31" r="2.3" fill="#0B0F14"/><circle cx="38" cy="31" r="2.3" fill="#0B0F14"/><polygon points="29,37 35,37 32,41" fill="#78350F"/><path d="M22 18l5 5M42 18l-5 5M14 34h5M45 34h5" stroke="#F59E0B" stroke-width="3" stroke-linecap="round"/>' },
    { id: 'tiger', label: 'Tiger', category: 'Animals', color: '#FB923C', svg: '<circle cx="32" cy="34" r="18" fill="#F97316"/><path d="M18 22l6 6M46 22l-6 6M22 28h6M36 28h6M32 20v6" stroke="#0B0F14" stroke-width="3" stroke-linecap="round"/><circle cx="26" cy="34" r="2.3" fill="#0B0F14"/><circle cx="38" cy="34" r="2.3" fill="#0B0F14"/><ellipse cx="32" cy="42" rx="7" ry="5" fill="#FFEDD5"/><polygon points="29,39 35,39 32,42" fill="#0B0F14"/>' },
    { id: 'elephant', label: 'Elephant', category: 'Animals', color: '#94A3B8', svg: '<ellipse cx="16" cy="30" rx="9" ry="13" fill="#64748B"/><ellipse cx="48" cy="30" rx="9" ry="13" fill="#64748B"/><circle cx="32" cy="31" r="15" fill="#94A3B8"/><path d="M29 36v13c0 3 2 5 5 5h3" stroke="#94A3B8" stroke-width="6" stroke-linecap="round" fill="none"/><circle cx="26" cy="28" r="2.2" fill="#0B0F14"/><circle cx="38" cy="28" r="2.2" fill="#0B0F14"/><path d="M22 39l-3 7M42 39l3 7" stroke="#F8FAFC" stroke-width="3" stroke-linecap="round"/>' },
    { id: 'wolf', label: 'Wolf', category: 'Animals', color: '#38BDF8', svg: '<polygon points="15,14 25,26 16,32" fill="#64748B"/><polygon points="49,14 39,26 48,32" fill="#64748B"/><polygon points="32,18 48,34 39,50 25,50 16,34" fill="#94A3B8"/><polygon points="32,34 40,48 24,48" fill="#E2E8F0"/><circle cx="26" cy="32" r="2.2" fill="#00D9FF"/><circle cx="38" cy="32" r="2.2" fill="#00D9FF"/><polygon points="29,42 35,42 32,46" fill="#0B0F14"/>' },
    { id: 'fox', label: 'Fox', category: 'Animals', color: '#F97316', svg: '<polygon points="14,14 27,25 16,33" fill="#EA580C"/><polygon points="50,14 37,25 48,33" fill="#EA580C"/><polygon points="32,20 50,35 32,52 14,35" fill="#F97316"/><polygon points="32,38 44,39 32,52 20,39" fill="#FFF7ED"/><circle cx="25" cy="33" r="2.2" fill="#0B0F14"/><circle cx="39" cy="33" r="2.2" fill="#0B0F14"/><circle cx="32" cy="48" r="2.5" fill="#0B0F14"/>' },
    { id: 'bear', label: 'Bear', category: 'Animals', color: '#A16207', svg: '<circle cx="18" cy="20" r="7" fill="#92400E"/><circle cx="46" cy="20" r="7" fill="#92400E"/><circle cx="32" cy="34" r="18" fill="#B45309"/><ellipse cx="32" cy="40" rx="8" ry="6" fill="#FDE68A"/><circle cx="25" cy="31" r="2.2" fill="#0B0F14"/><circle cx="39" cy="31" r="2.2" fill="#0B0F14"/><polygon points="29,37 35,37 32,41" fill="#0B0F14"/>' },
    { id: 'panda', label: 'Panda', category: 'Animals', color: '#E2E8F0', svg: '<circle cx="17" cy="20" r="7" fill="#0F172A"/><circle cx="47" cy="20" r="7" fill="#0F172A"/><circle cx="32" cy="35" r="18" fill="#F8FAFC"/><ellipse cx="24" cy="33" rx="5" ry="6" transform="rotate(-15 24 33)" fill="#0F172A"/><ellipse cx="40" cy="33" rx="5" ry="6" transform="rotate(15 40 33)" fill="#0F172A"/><circle cx="24" cy="33" r="2" fill="#FFFFFF"/><circle cx="40" cy="33" r="2" fill="#FFFFFF"/><polygon points="29,41 35,41 32,44" fill="#0F172A"/>' },
    { id: 'cat', label: 'Cat', category: 'Animals', color: '#F472B6', svg: '<polygon points="16,15 26,25 16,32" fill="#F472B6"/><polygon points="48,15 38,25 48,32" fill="#F472B6"/><circle cx="32" cy="36" r="16" fill="#FBCFE8"/><circle cx="26" cy="34" r="2.3" fill="#0B0F14"/><circle cx="38" cy="34" r="2.3" fill="#0B0F14"/><polygon points="30,39 34,39 32,42" fill="#EC4899"/><path d="M12 36h8M44 36h8M12 41h8M44 41h8" stroke="#9D174D" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'dog', label: 'Dog', category: 'Animals', color: '#D97706', svg: '<ellipse cx="15" cy="33" rx="6" ry="12" fill="#78350F"/><ellipse cx="49" cy="33" rx="6" ry="12" fill="#78350F"/><circle cx="32" cy="34" r="16" fill="#D97706"/><ellipse cx="32" cy="40" rx="8" ry="6" fill="#FEF3C7"/><circle cx="26" cy="31" r="2.2" fill="#0B0F14"/><circle cx="38" cy="31" r="2.2" fill="#0B0F14"/><ellipse cx="32" cy="38" rx="3.5" ry="2.5" fill="#0B0F14"/>' },
    { id: 'deer', label: 'Deer', category: 'Animals', color: '#CA8A04', svg: '<path d="M22 22L14 10M18 16h-6M42 22L50 10M46 16h6" stroke="#FDE68A" stroke-width="3" stroke-linecap="round"/><polygon points="32,22 45,35 37,50 27,50 19,35" fill="#B45309"/><circle cx="26" cy="34" r="2.2" fill="#0B0F14"/><circle cx="38" cy="34" r="2.2" fill="#0B0F14"/><polygon points="29,44 35,44 32,48" fill="#0B0F14"/>' },
    { id: 'horse', label: 'Horse', category: 'Animals', color: '#A855F7', svg: '<path d="M22 14l8 6 12 4 6 16-10 8-4-10-10 4-6-10z" fill="#A16207"/><path d="M22 14l-5 12 5 6" stroke="#451A03" stroke-width="4" stroke-linecap="round" fill="none"/><circle cx="34" cy="28" r="2.2" fill="#0B0F14"/><circle cx="43" cy="39" r="2" fill="#0B0F14"/>' },
    { id: 'rabbit', label: 'Rabbit', category: 'Animals', color: '#F8FAFC', svg: '<ellipse cx="24" cy="20" rx="5" ry="13" fill="#E2E8F0"/><ellipse cx="40" cy="20" rx="5" ry="13" fill="#E2E8F0"/><ellipse cx="24" cy="20" rx="2.5" ry="9" fill="#FDA4AF"/><ellipse cx="40" cy="20" rx="2.5" ry="9" fill="#FDA4AF"/><circle cx="32" cy="40" r="14" fill="#F8FAFC"/><circle cx="27" cy="38" r="2.2" fill="#0B0F14"/><circle cx="37" cy="38" r="2.2" fill="#0B0F14"/><polygon points="30,42 34,42 32,45" fill="#F43F5E"/>' },
    { id: 'monkey', label: 'Monkey', category: 'Animals', color: '#B45309', svg: '<circle cx="14" cy="34" r="6" fill="#92400E"/><circle cx="50" cy="34" r="6" fill="#92400E"/><circle cx="32" cy="34" r="16" fill="#92400E"/><ellipse cx="32" cy="37" rx="12" ry="10" fill="#FDE68A"/><circle cx="27" cy="32" r="2.2" fill="#0B0F14"/><circle cx="37" cy="32" r="2.2" fill="#0B0F14"/><path d="M27 41q5 4 10 0" stroke="#78350F" stroke-width="2.5" fill="none" stroke-linecap="round"/>' },
    { id: 'leopard', label: 'Leopard', category: 'Animals', color: '#FACC15', svg: '<circle cx="18" cy="21" r="6" fill="#EAB308"/><circle cx="46" cy="21" r="6" fill="#EAB308"/><circle cx="32" cy="35" r="17" fill="#FACC15"/><circle cx="24" cy="25" r="2" fill="#713F12"/><circle cx="40" cy="25" r="2" fill="#713F12"/><circle cx="32" cy="23" r="2" fill="#713F12"/><circle cx="26" cy="34" r="2.3" fill="#0B0F14"/><circle cx="38" cy="34" r="2.3" fill="#0B0F14"/><polygon points="29,40 35,40 32,44" fill="#0B0F14"/>' },
    { id: 'snake', label: 'Snake', category: 'Animals', color: '#22C55E', svg: '<path d="M16 46c0-10 32-10 32-20 0-8-16-12-24-4" stroke="#16A34A" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="23" cy="22" r="7" fill="#22C55E"/><circle cx="21" cy="20" r="2" fill="#0B0F14"/><path d="M16 25l-5 3M16 25l-4 5" stroke="#EF4444" stroke-width="2" stroke-linecap="round"/>' },

    // Birds (12)
    { id: 'eagle', label: 'Eagle', category: 'Birds', color: '#F5B942', svg: '<path d="M14 28c6-12 30-12 36 0l-6 14H20z" fill="#78350F"/><circle cx="32" cy="28" r="11" fill="#F8FAFC"/><polygon points="29,31 35,31 32,41" fill="#F5B942"/><circle cx="27" cy="27" r="2" fill="#0B0F14"/><circle cx="37" cy="27" r="2" fill="#0B0F14"/>' },
    { id: 'owl', label: 'Owl', category: 'Birds', color: '#A78BFA', svg: '<polygon points="18,16 26,24 18,28" fill="#7C3AED"/><polygon points="46,16 38,24 46,28" fill="#7C3AED"/><ellipse cx="32" cy="36" rx="16" ry="17" fill="#8B5CF6"/><circle cx="25" cy="32" r="6" fill="#F8FAFC"/><circle cx="39" cy="32" r="6" fill="#F8FAFC"/><circle cx="25" cy="32" r="2.6" fill="#0B0F14"/><circle cx="39" cy="32" r="2.6" fill="#0B0F14"/><polygon points="29,37 35,37 32,43" fill="#F59E0B"/>' },
    { id: 'peacock', label: 'Peacock', category: 'Birds', color: '#06B6D4', svg: '<path d="M12 36a20 20 0 0 1 40 0" fill="#0891B2"/><circle cx="18" cy="26" r="3" fill="#22C55E"/><circle cx="32" cy="18" r="3" fill="#22C55E"/><circle cx="46" cy="26" r="3" fill="#22C55E"/><ellipse cx="32" cy="40" rx="8" ry="11" fill="#0284C7"/><circle cx="32" cy="29" r="5" fill="#00D9FF"/><polygon points="30,31 34,31 32,35" fill="#F59E0B"/>' },
    { id: 'parrot', label: 'Parrot', category: 'Birds', color: '#EF4444', svg: '<circle cx="32" cy="28" r="14" fill="#EF4444"/><path d="M22 36l10 16 10-16" fill="#22C55E"/><circle cx="36" cy="26" r="5" fill="#F8FAFC"/><circle cx="36" cy="26" r="2.2" fill="#0B0F14"/><path d="M40 28c6 0 8 6 4 10l-6-4z" fill="#F59E0B"/>' },
    { id: 'falcon', label: 'Falcon', category: 'Birds', color: '#38BDF8', svg: '<polygon points="12,32 32,14 52,32 32,26" fill="#0284C7"/><polygon points="22,28 32,50 42,28" fill="#E2E8F0"/><polygon points="29,32 35,32 32,40" fill="#F59E0B"/><circle cx="27" cy="27" r="2" fill="#0B0F14"/><circle cx="37" cy="27" r="2" fill="#0B0F14"/>' },
    { id: 'penguin', label: 'Penguin', category: 'Birds', color: '#60A5FA', svg: '<ellipse cx="32" cy="35" rx="16" ry="19" fill="#0F172A"/><ellipse cx="32" cy="38" rx="11" ry="14" fill="#F8FAFC"/><circle cx="27" cy="27" r="2.2" fill="#0B0F14"/><circle cx="37" cy="27" r="2.2" fill="#0B0F14"/><polygon points="28,31 36,31 32,37" fill="#F97316"/>' },
    { id: 'crow', label: 'Crow', category: 'Birds', color: '#64748B', svg: '<circle cx="28" cy="28" r="12" fill="#1E293B"/><path d="M20 36l8 16 12-12z" fill="#334155"/><polygon points="38,24 52,29 38,32" fill="#94A3B8"/><circle cx="31" cy="25" r="2.2" fill="#00D9FF"/>' },
    { id: 'swan', label: 'Swan', category: 'Birds', color: '#F8FAFC', svg: '<ellipse cx="36" cy="42" rx="15" ry="9" fill="#F8FAFC"/><path d="M26 42c-4-10-4-24 4-24 5 0 6 5 3 8" stroke="#F8FAFC" stroke-width="6" stroke-linecap="round" fill="none"/><polygon points="34,21 42,24 34,26" fill="#F97316"/><circle cx="32" cy="21" r="1.6" fill="#0B0F14"/>' },
    { id: 'flamingo', label: 'Flamingo', category: 'Birds', color: '#EC4899', svg: '<ellipse cx="35" cy="40" rx="13" ry="9" fill="#EC4899"/><path d="M26 40c-2-12 0-24 6-24 4 0 5 4 3 6" stroke="#F472B6" stroke-width="5.5" stroke-linecap="round" fill="none"/><polygon points="35,19 42,23 36,25" fill="#0F172A"/><path d="M35 48v8" stroke="#F472B6" stroke-width="2.5"/>' },
    { id: 'duck', label: 'Duck', category: 'Birds', color: '#FACC15', svg: '<circle cx="30" cy="27" r="12" fill="#15803D"/><ellipse cx="32" cy="43" rx="15" ry="9" fill="#854D0E"/><polygon points="39,26 52,29 40,33" fill="#FACC15"/><circle cx="33" cy="24" r="2.2" fill="#0B0F14"/>' },
    { id: 'kingfisher', label: 'Kingfisher', category: 'Birds', color: '#00D9FF', svg: '<circle cx="28" cy="28" r="11" fill="#0284C7"/><path d="M20 34l8 16 10-10z" fill="#F97316"/><polygon points="37,25 54,28 37,31" fill="#0F172A"/><circle cx="31" cy="26" r="2" fill="#FFFFFF"/>' },
    { id: 'dove', label: 'Dove', category: 'Birds', color: '#E2E8F0', svg: '<path d="M14 34c8-12 18-10 22-4 6-10 16-8 14 2-4 14-20 18-36 2z" fill="#F8FAFC"/><polygon points="48,27 54,29 48,31" fill="#F59E0B"/><circle cx="45" cy="27" r="1.6" fill="#0B0F14"/>' },

    // Other (15)
    { id: 'dragon', label: 'Dragon', category: 'Other', color: '#EF4444', svg: '<polygon points="18,14 26,24 18,28" fill="#F59E0B"/><polygon points="46,14 38,24 46,28" fill="#F59E0B"/><polygon points="32,18 48,34 38,50 26,50 16,34" fill="#DC2626"/><circle cx="26" cy="33" r="2.5" fill="#FACC15"/><circle cx="38" cy="33" r="2.5" fill="#FACC15"/><path d="M26 43l6 4 6-4" stroke="#F59E0B" stroke-width="3" fill="none"/>' },
    { id: 'phoenix', label: 'Phoenix', category: 'Other', color: '#F97316', svg: '<path d="M12 24l16 10 4-18 4 18 16-10-10 20-10 8-10-8z" fill="#F97316"/><polygon points="32,20 39,36 32,46 25,36" fill="#FACC15"/>' },
    { id: 'crown', label: 'Crown', category: 'Other', color: '#F5B942', svg: '<polygon points="12,44 14,20 25,31 32,16 39,31 50,20 52,44" fill="#F5B942"/><rect x="12" y="45" width="40" height="6" rx="2" fill="#D97706"/><circle cx="32" cy="14" r="3" fill="#00D9FF"/>' },
    { id: 'rocket', label: 'Rocket', category: 'Other', color: '#00D9FF', svg: '<path d="M32 10c10 8 12 22 8 32H24c-4-10-2-24 8-32z" fill="#E2E8F0"/><circle cx="32" cy="27" r="5" fill="#00D9FF"/><polygon points="24,34 15,44 24,42" fill="#EF4444"/><polygon points="40,34 49,44 40,42" fill="#EF4444"/><polygon points="28,44 36,44 32,54" fill="#F59E0B"/>' },
    { id: 'lightning', label: 'Lightning', category: 'Other', color: '#FACC15', svg: '<polygon points="36,10 18,35 30,35 26,54 46,28 33,28" fill="#FACC15"/>' },
    { id: 'star', label: 'Star', category: 'Other', color: '#F5B942', svg: '<polygon points="32,10 38,24 54,26 42,36 45,52 32,44 19,52 22,36 10,26 26,24" fill="#F5B942"/>' },
    { id: 'shield', label: 'Shield', category: 'Other', color: '#00D9FF', svg: '<path d="M32 10l18 7v15c0 11-8 19-18 22-10-3-18-11-18-22V17z" fill="#0284C7" stroke="#00D9FF" stroke-width="2.5"/><path d="M32 16v32" stroke="#F8FAFC" stroke-width="2.5"/>' },
    { id: 'skull', label: 'Skull', category: 'Other', color: '#E2E8F0', svg: '<circle cx="32" cy="30" r="16" fill="#E2E8F0"/><rect x="24" y="40" width="16" height="10" rx="3" fill="#E2E8F0"/><circle cx="26" cy="30" r="4" fill="#0B0F14"/><circle cx="38" cy="30" r="4" fill="#0B0F14"/><path d="M28 45v5M32 45v5M36 45v5" stroke="#0B0F14" stroke-width="2"/>' },
    { id: 'robot', label: 'Robot', category: 'Other', color: '#38BDF8', svg: '<line x1="32" y1="10" x2="32" y2="18" stroke="#00D9FF" stroke-width="3"/><circle cx="32" cy="10" r="3" fill="#F5B942"/><rect x="16" y="18" width="32" height="28" rx="6" fill="#475569" stroke="#00D9FF" stroke-width="2"/><circle cx="25" cy="30" r="3.5" fill="#00D9FF"/><circle cx="39" cy="30" r="3.5" fill="#00D9FF"/><rect x="24" y="38" width="16" height="4" rx="2" fill="#E2E8F0"/>' },
    { id: 'alien', label: 'Alien', category: 'Other', color: '#22C55E', svg: '<path d="M32 12c12 0 18 10 16 22-2 10-10 18-16 18s-14-8-16-18c-2-12 4-22 16-22z" fill="#22C55E"/><ellipse cx="25" cy="31" rx="4.5" ry="6" transform="rotate(-20 25 31)" fill="#0B0F14"/><ellipse cx="39" cy="31" rx="4.5" ry="6" transform="rotate(20 39 31)" fill="#0B0F14"/>' },
    { id: 'trophy', label: 'Trophy', category: 'Other', color: '#F5B942', svg: '<path d="M20 14h24v12c0 8-5 13-12 13s-12-5-12-13z" fill="#F5B942"/><path d="M20 18h-6c0 8 4 11 6 11M44 18h6c0 8-4 11-6 11" stroke="#F5B942" stroke-width="3" fill="none"/><rect x="29" y="39" width="6" height="8" fill="#D97706"/><rect x="21" y="47" width="22" height="5" rx="2" fill="#F5B942"/>' },
    { id: 'diamond', label: 'Diamond', category: 'Other', color: '#00D9FF', svg: '<polygon points="20,14 44,14 54,28 32,52 10,28" fill="#00D9FF"/><polygon points="20,14 44,14 32,28" fill="#A5F3FC"/><polygon points="10,28 54,28 32,52" fill="#0284C7"/>' },
    { id: 'fire', label: 'Fire', category: 'Other', color: '#F97316', svg: '<path d="M34 10c4 10-4 14 2 20 3-4 6-7 6-12 6 6 8 16 4 24-3 6-9 10-14 10-9 0-16-7-16-16 0-10 8-18 18-26z" fill="#F97316"/><path d="M32 30c3 5 0 9 2 13 3-2 4-5 4-8 3 4 3 9 0 13-2 3-5 4-8 4-5 0-8-4-8-9 0-5 4-9 10-13z" fill="#FACC15"/>' },
    { id: 'sword', label: 'Sword', category: 'Other', color: '#CBD5E1', svg: '<polygon points="48,10 54,16 28,42 22,36" fill="#E2E8F0"/><path d="M18 32l14 14" stroke="#F5B942" stroke-width="4" stroke-linecap="round"/><path d="M14 50l9-9" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/>' },
    { id: 'controller', label: 'Gamepad', category: 'Other', color: '#A855F7', svg: '<rect x="12" y="22" width="40" height="22" rx="11" fill="#7C3AED"/><path d="M22 29v8M18 33h8" stroke="#F8FAFC" stroke-width="3" stroke-linecap="round"/><circle cx="42" cy="30" r="2.2" fill="#00D9FF"/><circle cx="46" cy="34" r="2.2" fill="#F5B942"/>' },
  ];

  const ICON_MAP = Object.create(null);
  ICONS.forEach((icon) => {
    ICON_MAP[icon.id] = icon;
  });

  function getIcon(id) {
    return ICON_MAP[id] || ICON_MAP.eagle;
  }

  function renderIconSvg(id, sizeClass) {
    const icon = getIcon(id);
    return (
      '<span class="team-avatar ' +
      (sizeClass || '') +
      '" title="' +
      icon.label +
      '"><svg viewBox="0 0 64 64" aria-hidden="true">' +
      icon.svg +
      '</svg></span>'
    );
  }

  global.PixelIcons = {
    ICONS,
    getIcon,
    renderIconSvg,
  };
})(window);
