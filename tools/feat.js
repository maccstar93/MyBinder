// ---------- Bild-Merkmale (identisch in App und Index-Skript tools/build-index.mjs) ----------
// Eingabe: Kartenbild als RGBA, auf genau 200 × 280 Pixel skaliert.
// Ausgabe: 128-Bit-Wahrnehmungs-Hash (DCT) des Bildfensters + 3 × 3-Farbraster.
const FEAT={W:200,H:280,AX:16,AY:31,AW:168,AH:120,N:32,K:16,BITS:128,CB:27};
const FEAT_COS=(()=>{const N=FEAT.N,K=FEAT.K,c=new Float64Array(K*N);for(let u=0;u<K;u++)for(let x=0;x<N;x++)c[u*N+x]=Math.cos((2*x+1)*u*Math.PI/(2*N));return c})();
const FEAT_ZZ=(()=>{const a=[];for(let s=1;a.length<FEAT.BITS;s++)for(let v=0;v<=s&&a.length<FEAT.BITS;v++){const u=s-v;if(u<FEAT.K&&v<FEAT.K)a.push(v*FEAT.K+u)}return a})();
const FEAT_MAP=(()=>{const {AX,AY,AW,AH,N}=FEAT,mx=new Int16Array(AW),my=new Int16Array(AH),cx=new Int8Array(AW),cy=new Int8Array(AH);for(let i=0;i<AW;i++){mx[i]=Math.floor(i*N/AW);cx[i]=Math.floor(i*3/AW)}for(let i=0;i<AH;i++){my[i]=Math.floor(i*N/AH);cy[i]=Math.floor(i*3/AH)}return {mx,my,cx,cy}})();
function cardFeat(p){const {W,AX,AY,AW,AH,N,K,BITS}=FEAT,{mx,my,cx,cy}=FEAT_MAP,g=new Float64Array(N*N),gn=new Float64Array(N*N),col=new Float64Array(27),cn=new Float64Array(9);
 for(let y=0;y<AH;y++){const row=(AY+y)*W,ty=my[y]*N,ky=cy[y]*3;for(let x=0;x<AW;x++){const i=(row+AX+x)*4,r=p[i],gg=p[i+1],b=p[i+2],t=ty+mx[x],k=ky+cx[x];g[t]+=.299*r+.587*gg+.114*b;gn[t]++;col[k*3]+=r;col[k*3+1]+=gg;col[k*3+2]+=b;cn[k]++}}
 for(let i=0;i<N*N;i++)g[i]/=gn[i]||1;
 const T=new Float64Array(K*N);for(let y=0;y<N;y++)for(let u=0;u<K;u++){let s=0;const cu=u*N,gy=y*N;for(let x=0;x<N;x++)s+=g[gy+x]*FEAT_COS[cu+x];T[u*N+y]=s}
 const F=new Float64Array(K*K);for(let v=0;v<K;v++)for(let u=0;u<K;u++){let s=0;const cv=v*N,tu=u*N;for(let y=0;y<N;y++)s+=FEAT_COS[cv+y]*T[tu+y];F[v*K+u]=s}
 const vals=FEAT_ZZ.map(i=>F[i]),med=vals.slice().sort((a,b)=>a-b)[BITS>>1],h=new Uint32Array(BITS/32);vals.forEach((v,i)=>{if(v>med)h[i>>5]|=1<<(i&31)});
 const c=new Uint8Array(27);for(let k=0;k<9;k++)for(let j=0;j<3;j++)c[k*3+j]=Math.round(col[k*3+j]/(cn[k]||1));return {h,c}}
function pop32(x){x-=(x>>>1)&0x55555555;x=(x&0x33333333)+((x>>>2)&0x33333333);return(((x+(x>>>4))&0x0F0F0F0F)*0x01010101)>>>24}
function colNorm(c,o=0){let m=0;for(let i=0;i<27;i++)m+=c[o+i];m/=27;let s=0;for(let i=0;i<27;i++)s+=(c[o+i]-m)**2;s=Math.sqrt(s/27)||1;const r=new Float32Array(27);for(let i=0;i<27;i++)r[i]=(c[o+i]-m)/s;return r}
