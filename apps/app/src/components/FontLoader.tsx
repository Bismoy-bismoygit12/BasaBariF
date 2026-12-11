import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  NotoSansBengali_400Regular,
  NotoSansBengali_500Medium,
  NotoSansBengali_600SemiBold,
  NotoSansBengali_700Bold,
} from '@expo-google-fonts/noto-sans-bengali';

const INTER = {
  '400': PlusJakartaSans_400Regular,
  '500': PlusJakartaSans_500Medium,
  '600': PlusJakartaSans_600SemiBold,
  '700': PlusJakartaSans_700Bold,
  '800': PlusJakartaSans_800ExtraBold,
};
const BANGLA = {
  '400': NotoSansBengali_400Regular,
  '500': NotoSansBengali_500Medium,
  '600': NotoSansBengali_600SemiBold,
  '700': NotoSansBengali_700Bold,
  '800': NotoSansBengali_700Bold,
};

/**
 * Web: registers "Plus Jakarta Sans" and "Noto Sans Bengali" for every weight and makes them the page font, with
 * Bangla glyphs falling through to Noto Sans Bengali. Also adds focus rings, smooth hover and the
 * reduced-motion rule. Native: loads the Plus Jakarta Sans families that `font()` in theme.ts refers to.
 */
function WebFonts() {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById('bb-fonts')) return;
    const faces: string[] = [];
    for (const [w, mod] of Object.entries(INTER)) {
      faces.push(`@font-face{font-family:'BB Jakarta';src:url('${Asset.fromModule(mod).uri}') format('truetype');font-weight:${w};font-display:swap}`);
    }
    for (const [w, mod] of Object.entries(BANGLA)) {
      faces.push(
        `@font-face{font-family:'BB Bangla';src:url('${Asset.fromModule(mod).uri}') format('truetype');font-weight:${w};font-display:swap}`,
      );
    }
    const css = `${faces.join('\n')}
html,body{background:#FBFAF8;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
div,span,input,textarea,select,button,a{font-family:'BB Jakarta','BB Bangla',system-ui,-apple-system,'Segoe UI',sans-serif !important;font-feature-settings:'tnum'}
[role="button"],[role="tab"],[role="link"],[role="checkbox"],[role="switch"]{transition:background-color .16s ease,border-color .16s ease,box-shadow .16s ease,color .16s ease}
[role="button"]:focus-visible,[role="tab"]:focus-visible,[role="link"]:focus-visible,[role="checkbox"]:focus-visible,[role="switch"]:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #EA580C;outline-offset:2px}
input:focus,textarea:focus{border-color:#EA580C !important;box-shadow:0 0 0 3px rgba(234,88,12,.14)}
::selection{background:#FED7AA}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:#E2DBD3;border-radius:10px;border:2px solid #FBFAF8}
[data-fx="tile"]{position:relative;transition:transform .35s cubic-bezier(.3,1.8,.5,1),box-shadow .3s;transform-style:preserve-3d}
[data-fx="tile"]::after{content:"";position:absolute;top:-60%;left:-90%;width:50%;height:220%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.55),transparent);transform:rotate(25deg);transition:left .7s ease;pointer-events:none}
[role="button"]:hover [data-fx="tile"],[data-fx="tile"]:hover{transform:perspective(320px) translateY(-3px) rotateX(10deg) rotateY(-10deg)}
[role="button"]:hover [data-fx="tile"]::after,[data-fx="tile"]:hover::after{left:140%}
[data-fx="lift"]{transition:transform .25s ease,box-shadow .25s ease}[data-fx="lift"]:hover{transform:translateY(-2px)}
html[data-reduce-motion] *,html[data-reduce-motion] *::before,html[data-reduce-motion] *::after{animation-duration:.01ms !important;transition-duration:.01ms !important}html[data-reduce-motion] [data-fx="tile"]{transform:none !important}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation-duration:.01ms !important;transition-duration:.01ms !important}[data-fx="tile"]{transform:none !important}}`;
    const el = document.createElement('style');
    el.id = 'bb-fonts';
    el.textContent = css;
    document.head.appendChild(el);
  }, []);
  return null;
}

export function FontLoader({ children }: { children: React.ReactNode }) {
  const [loaded] = useFonts(
    Platform.OS === 'web'
      ? {}
      : {
          PlusJakartaSans_400Regular,
          PlusJakartaSans_500Medium,
          PlusJakartaSans_600SemiBold,
          PlusJakartaSans_700Bold,
          PlusJakartaSans_800ExtraBold,
          NotoSansBengali_400Regular,
          NotoSansBengali_600SemiBold,
        },
  );
  if (Platform.OS === 'web') {
    return (
      <>
        <WebFonts />
        {children}
      </>
    );
  }
  // Native: render once fonts are ready so text never flashes in a fallback face.
  return loaded ? <>{children}</> : null;
}
