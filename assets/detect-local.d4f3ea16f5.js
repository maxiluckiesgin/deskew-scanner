/* Deteksi sudut kertas lokal — murni array, tanpa DOM.
   Berkas ini dipakai bersama oleh halaman (cadangan bila Web Worker
   tidak tersedia) dan assets/detect-worker.<hash>.js (jalur utama),
   supaya deteksi berat tidak pernah berjalan di main thread halaman.
   Mendukung banyak dokumen dalam satu foto (mis. dua lembar terpisah):
   detectPaperQuads mengembalikan beberapa quad terpisah, masing-masing
   dengan keyakinannya; detectPaperQuad tetap mengembalikan satu quad
   terbaik sebagai cadangan. */
/* ================= sugesti sudut otomatis ================= */
/* Deteksi sugesti sudut kertas — murni array, tanpa DOM.
   Input: rgba Uint8ClampedArray, w, h (sudah di-downscale).
   Output: {corners:[{x,y}x4 ternormalisasi TL,TR,BR,BL], confidence:0..1, level} | null */
function collectPaperCandidates(rgba, w, h){
  var N = w*h;
  if (N < 400) return [];
  var gray = new Float32Array(N);
  for (var i=0;i<N;i++){
    var j=i*4;
    gray[i] = 0.299*rgba[j] + 0.587*rgba[j+1] + 0.114*rgba[j+2];
  }
  gray = boxBlur(gray,w,h,1); gray = boxBlur(gray,w,h,1);

  // gradien Sobel gabungan kanal RGB: tepi strip berwarna (mis. grid
  // merah muda di atas meja putih kebiruan) hampir tak terlihat di
  // grayscale, tetapi jelas di selisih kanal warna
  var grad = new Float32Array(N);
  for (var y=1;y<h-1;y++){
    for (var x=1;x<w-1;x++){
      var p=y*w+x, acc=0;
      for (var ch=0;ch<3;ch++){
        var o=p*4+ch, ow=w*4;
        var gx = -rgba[o-ow-4]-2*rgba[o-4]-rgba[o+ow-4]
                 +rgba[o-ow+4]+2*rgba[o+4]+rgba[o+ow+4];
        var gy = -rgba[o-ow-4]-2*rgba[o-ow]-rgba[o-ow+4]
                 +rgba[o+ow-4]+2*rgba[o+ow]+rgba[o+ow+4];
        acc += gx*gx+gy*gy;
      }
      grad[p] = Math.sqrt(acc)/1020; // ~0..2.4
    }
  }
  // kanal lawan warna: seberapa dominan satu kanal atas dua lainnya.
  // Lembar kemerahan tipis (R dominan), meja putih kebiruan
  // (B dominan) — mask lawan warna memisahkan keduanya jadi komponen
  // terpisah walau kecerahannya nyaris sama.
  var opp = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  var sat = new Float32Array(N);
  for (i=0;i<N;i++){
    j=i*4;
    var rC=rgba[j], gC=rgba[j+1], bC=rgba[j+2];
    opp[0][i]=rC-(gC+bC)/2; opp[1][i]=gC-(rC+bC)/2; opp[2][i]=bC-(rC+gC)/2;
    sat[i]=Math.max(rC,gC,bC)-Math.min(rC,gC,bC);
  }
  for (var oc=0;oc<3;oc++) opp[oc]=boxBlur(opp[oc],w,h,1);
  sat=boxBlur(sat,w,h,1);
  var gradRef = Math.max(0.04, percentileSample(grad, 0.92));

  // statistik gray
  var sorted = sampleSorted(gray);
  function pct(q){ return sorted[Math.min(sorted.length-1, Math.floor(q*sorted.length))]; }
  var otsuT = otsu(gray);

  // jarak warna dari warna latar (median piksel tepi frame)
  var border = [];
  for (var bx=0;bx<w;bx++){ border.push(bx); border.push((h-1)*w+bx); }
  for (var by=0;by<h;by++){ border.push(by*w); border.push(by*w+w-1); }
  function medianChannel(off){
    var vals = border.map(function(p){ return rgba[p*4+off]; }).sort(function(a,b){return a-b;});
    return vals[Math.floor(vals.length/2)];
  }
  var br=medianChannel(0), bg=medianChannel(1), bb=medianChannel(2);
  var dist = new Float32Array(N);
  for (i=0;i<N;i++){
    j=i*4;
    var dr=rgba[j]-br, dg=rgba[j+1]-bg, db=rgba[j+2]-bb;
    dist[i]=Math.min(255, Math.sqrt(dr*dr+dg*dg+db*db)*0.9);
  }
  dist = boxBlur(dist,w,h,1);
  var distT = otsu(dist);

  var masks = [];
  var thresholds = uniqueNums([otsuT, pct(0.30), pct(0.45), pct(0.60), pct(0.75)]);
  thresholds.forEach(function(t){
    masks.push(maskFrom(gray,t,1));   // lebih terang dari t
    masks.push(maskFrom(gray,t,-1));  // lebih gelap dari t
  });
  masks.push(maskFrom(dist, Math.max(18,distT), 1)); // beda warna dari latar
  for (oc=0;oc<3;oc++){
    masks.push(maskFrom(opp[oc], 3, 1));
    masks.push(maskFrom(opp[oc], 7, 1));
  }
  masks.push(maskFrom(sat, Math.max(16,otsu(sat)), 1));
  masks.push(maskFrom(sat, 30, 1));

  var pool = [];
  for (var m=0;m<masks.length;m++){
    var cands = candidatesFromMask(masks[m], w, h, gray, grad, gradRef, rgba);
    for (var ci=0;ci<cands.length;ci++) pool.push(cands[ci]);
  }
  if (!pool.length) return [];
  // normalisasi + dedupe quad yang nyaris sama, simpan skor tertinggi
  pool = pool.map(function(c){
    var corners=c.corners.map(function(pt){ return {x:pt.x/w, y:pt.y/h}; });
    return { corners:corners,
      confidence:Math.max(0,Math.min(1,c.score)),
      areaFrac:quadArea(corners), debug:c.debug };
  }).sort(function(a,b){ return b.confidence-a.confidence; });
  var kept=[];
  pool.forEach(function(c){
    for (var k=0;k<kept.length;k++)
      if (quadIoU(kept[k].corners, c.corners) > 0.72) return;
    kept.push(c);
  });
  return kept;
}

function levelOf(conf){
  return conf>=0.62 ? "tinggi" : (conf>=0.48 ? "sedang" : "rendah");
}

/* Satu quad terbaik (perilaku lama, cadangan satu dokumen). */
function detectPaperQuad(rgba, w, h){
  var pool = collectPaperCandidates(rgba, w, h);
  if (!pool.length) return null;
  var best = pool[0];
  return { corners:best.corners, confidence:best.confidence,
    level:levelOf(best.confidence), debug:best.debug };
}

/* Kandidat quad untuk halaman: halaman yang memutuskan berapa dokumen
   dipakai (awal: satu terbaik; Tambah dokumen: satu berikutnya yang
   tidak tumpang tindih dokumen yang sudah ada). docs = himpunan
   non-tumpang-tindih dari selectQuadSet, candidates = pool kandidat
   terurut keyakinan untuk pencarian dokumen berikutnya. */
function detectPaperQuads(rgba, w, h){
  var pool = collectPaperCandidates(rgba, w, h);
  if (!pool.length) return null;
  var docs = selectQuadSet(pool).map(function(c){
    return { corners:c.corners, confidence:c.confidence,
      level:levelOf(c.confidence), debug:c.debug };
  });
  var candidates = pool.slice(0, 24).map(function(c){
    return { corners:c.corners, confidence:c.confidence,
      level:levelOf(c.confidence), areaFrac:c.areaFrac, debug:c.debug };
  });
  var avg = docs.reduce(function(a,d){ return a+d.confidence; },0)/docs.length;
  return { docs:docs, candidates:candidates, corners:docs[0].corners,
    confidence:avg, level:levelOf(avg) };
}

/* IoU dua quad ternormalisasi lewat sampling grid pada bbox gabungan.
   Mengembalikan {iou, interOverMin} — yang kedua menangkap quad yang
   tertelan quad lain walau IoU-nya kecil. */
function quadOverlap(a, b){
  function bbox(c){
    var xs=c.map(function(p){return p.x;}), ys=c.map(function(p){return p.y;});
    return {x0:Math.min.apply(null,xs), x1:Math.max.apply(null,xs),
            y0:Math.min.apply(null,ys), y1:Math.max.apply(null,ys)};
  }
  var ba=bbox(a), bb=bbox(b);
  var x0=Math.min(ba.x0,bb.x0), x1=Math.max(ba.x1,bb.x1);
  var y0=Math.min(ba.y0,bb.y0), y1=Math.max(ba.y1,bb.y1);
  if (x1<=x0 || y1<=y0) return {iou:0, interOverMin:0};
  function inside(p,c){
    var ins=false;
    for (var i=0,j=3;i<4;j=i++){
      var xi=c[i].x, yi=c[i].y, xj=c[j].x, yj=c[j].y;
      if (((yi>p.y)!==(yj>p.y)) && (p.x < (xj-xi)*(p.y-yi)/(yj-yi)+xi)) ins=!ins;
    }
    return ins;
  }
  var G=36, inA=0, inB=0, inBoth=0;
  for (var gy=0;gy<G;gy++) for (var gx=0;gx<G;gx++){
    var p={x:x0+(gx+0.5)/G*(x1-x0), y:y0+(gy+0.5)/G*(y1-y0)};
    var ia=inside(p,a), ib=inside(p,b);
    if (ia) inA++; if (ib) inB++; if (ia&&ib) inBoth++;
  }
  var union=inA+inB-inBoth;
  return { iou: union?inBoth/union:0,
           interOverMin: Math.min(inA,inB)?inBoth/Math.min(inA,inB):0 };
}
function quadIoU(a,b){ return quadOverlap(a,b).iou; }

/* Urutan baca: baris dari atas, dalam baris dari kiri. Dua strip
   berdampingan = satu baris; dua strip bertumpuk = dua baris. */
function readingOrderDocs(docs){
  var items=docs.map(function(d){
    var xs=d.corners.map(function(p){return p.x;}),
        ys=d.corners.map(function(p){return p.y;});
    return {doc:d, x0:Math.min.apply(null,xs), x1:Math.max.apply(null,xs),
            y0:Math.min.apply(null,ys), y1:Math.max.apply(null,ys)};
  }).sort(function(a,b){ return a.y0-b.y0 || a.x0-b.x0; });
  var rows=[];
  items.forEach(function(it){
    var placed=false;
    for (var r=0;r<rows.length;r++){
      var row=rows[r];
      var overlap=Math.min(it.y1,row.y1)-Math.max(it.y0,row.y0);
      var minH=Math.min(it.y1-it.y0, row.y1-row.y0);
      if (minH>0 && overlap>0.45*minH){
        row.items.push(it);
        row.y0=Math.min(row.y0,it.y0); row.y1=Math.max(row.y1,it.y1);
        placed=true; break;
      }
    }
    if (!placed) rows.push({y0:it.y0,y1:it.y1,items:[it]});
  });
  rows.sort(function(a,b){ return a.y0-b.y0; });
  var out=[];
  rows.forEach(function(row){
    row.items.sort(function(a,b){ return a.x0-b.x0; });
    row.items.forEach(function(it){ out.push(it.doc); });
  });
  return out;
}

/* Pilih himpunan quad yang tidak tumpang tindih. Himpunan banyak
   dokumen hanya menang bila jelas lebih baik dari quad tunggal
   terbaik, supaya satu dokumen berisi gambar/tabel tidak terpecah:
   - tiap dokumen keyakinan >= 0,55, luas >= 6% foto, dan
     komponennya mengisi quad-nya (bukan pita latar);
   - nilai himpunan (jumlah keyakinan dikurangi penalti per dokumen
     tambahan) mengalahkan quad tunggal terbaik dengan margin;
   - dokumen-dokumen itu menutupi area jauh lebih luas dari quad
     tunggal terbaik (strip kedua di luar strip pertama), ATAU quad
     tunggal terbaik menelan hampir seluruh foto (latar+semua strip
     terbaca sebagai satu quad raksasa). */
function selectQuadSet(pool){
  var cands=pool.filter(function(c){
    return c.confidence>=0.48 && c.areaFrac>=0.03 && c.areaFrac<=0.97;
  }).sort(function(a,b){ return b.confidence-a.confidence; });
  if (!cands.length) return pool.length?[pool[0]]:[];
  var bestSingle=cands[0];
  /* kandidat yang layak jadi salah satu dari banyak dokumen: lebih
     ketat dari quad tunggal, karena potongan latar di antara dua
     dokumen (mis. pita meja di antara dua strip) dan fragmen kecil
     tidak boleh ikut terpilih. fill = rasio komponen terhadap quad;
     pita latar biasanya fill dan kontrasnya rendah. */
  var eligible=cands.filter(function(c){
    if (c.confidence<0.55 || c.areaFrac<0.06 || c.areaFrac>0.85) return false;
    if (c.debug && typeof c.debug.fill==="number" &&
        !(c.debug.fill>=0.65 &&
          (typeof c.debug.contrast!=="number" || c.debug.contrast>=0.1) &&
          (typeof c.debug.angle!=="number" || c.debug.angle>=0.7)))
      return false;
    return true;
  });
  function greedy(order){
    var accepted=[];
    order.forEach(function(c){
      if (accepted.length>=6) return;
      for (var i=0;i<accepted.length;i++){
        var ov=quadOverlap(c.corners, accepted[i].corners);
        /* NMS IoU 0,3: strip berdampingan yang sedikit bersentuhan
           tidak saling menekan; yang tertelan quad lain tetap ditolak */
        if (ov.iou>0.3 || ov.interOverMin>=0.45) return;
      }
      accepted.push(c);
    });
    return accepted;
  }
  /* nilai himpunan: keyakinan berbobot luas (fragmen kecil tidak
     mengalahkan dokumen utuh) dikurangi penalti per dokumen tambahan */
  function value(set){
    return set.reduce(function(a,c){
      return a + c.confidence*(0.55+0.45*Math.min(1,c.areaFrac/0.3));
    },0) - 0.12*(set.length-1);
  }
  var orders=[
    eligible,
    eligible.slice().sort(function(a,b){
      return b.confidence/(0.3+b.areaFrac) - a.confidence/(0.3+a.areaFrac);
    }),
    eligible.slice().sort(function(a,b){ return b.areaFrac-a.areaFrac; }),
    /* tanpa quad raksasa penelan latar: strip-strip di dalamnya */
    eligible.filter(function(c){ return c.areaFrac<=0.6; }),
    eligible.filter(function(c){ return c.areaFrac<=0.45; })
  ];
  var bestSet=null;
  orders.forEach(function(order){
    var set=greedy(order);
    if (set.length>=2 && (!bestSet || value(set)>value(bestSet))) bestSet=set;
  });
  if (bestSet){
    var unionArea=bestSet.reduce(function(a,c){ return a+c.areaFrac; },0);
    if (value(bestSet)>=bestSingle.confidence+0.16 &&
        (unionArea>bestSingle.areaFrac*1.22 || bestSingle.areaFrac>0.72))
      return readingOrderDocs(bestSet);
  }
  return [bestSingle];
}

function uniqueNums(arr){
  var out=[];
  arr.forEach(function(v){ v=Math.round(v);
    if (out.every(function(u){return Math.abs(u-v)>6;})) out.push(v); });
  return out;
}
function boxBlur(src,w,h,r){
  var tmp=new Float32Array(src.length), out=new Float32Array(src.length);
  var x,y,p,k,sum,cnt;
  for(y=0;y<h;y++) for(x=0;x<w;x++){
    sum=0;cnt=0;
    for(k=-r;k<=r;k++){ var xx=x+k; if(xx<0||xx>=w) continue; sum+=src[y*w+xx]; cnt++; }
    tmp[y*w+x]=sum/cnt;
  }
  for(y=0;y<h;y++) for(x=0;x<w;x++){
    sum=0;cnt=0;
    for(k=-r;k<=r;k++){ var yy=y+k; if(yy<0||yy>=h) continue; sum+=tmp[yy*w+x]; cnt++; }
    out[y*w+x]=sum/cnt;
  }
  return out;
}
function sampleSorted(arr){
  var step=Math.max(1, Math.floor(arr.length/20000)), vals=[];
  for(var i=0;i<arr.length;i+=step) vals.push(arr[i]);
  vals.sort(function(a,b){return a-b;});
  return vals;
}
function percentileSample(arr,q){
  var s=sampleSorted(arr);
  return s[Math.min(s.length-1, Math.floor(q*s.length))];
}
function otsu(arr){
  var hist=new Float64Array(256), total=0;
  for(var i=0;i<arr.length;i+=2){ hist[Math.max(0,Math.min(255,arr[i]|0))]++; total++; }
  var sum=0; for(i=0;i<256;i++) sum+=i*hist[i];
  var sumB=0,wB=0,maxVar=-1,thr=127;
  for(i=0;i<256;i++){
    wB+=hist[i]; if(!wB) continue;
    var wF=total-wB; if(!wF) break;
    sumB+=i*hist[i];
    var mB=sumB/wB, mF=(sum-sumB)/wF;
    var between=wB*wF*(mB-mF)*(mB-mF);
    if(between>maxVar){ maxVar=between; thr=i; }
  }
  return thr;
}
function maskFrom(arr,t,dir){
  var mask=new Uint8Array(arr.length);
  for(var i=0;i<arr.length;i++) mask[i]= dir>0 ? (arr[i]>t?1:0) : (arr[i]<=t?1:0);
  return mask;
}
/* morfologi biner separable */
function dilate(mask,w,h,r){
  var tmp=new Uint8Array(mask.length), out=new Uint8Array(mask.length), x,y,k;
  for(y=0;y<h;y++) for(x=0;x<w;x++){
    var v=0;
    for(k=-r;k<=r;k++){ var xx=x+k; if(xx>=0&&xx<w&&mask[y*w+xx]){v=1;break;} }
    tmp[y*w+x]=v;
  }
  for(y=0;y<h;y++) for(x=0;x<w;x++){
    var v2=0;
    for(k=-r;k<=r;k++){ var yy=y+k; if(yy>=0&&yy<h&&tmp[yy*w+x]){v2=1;break;} }
    out[y*w+x]=v2;
  }
  return out;
}
function erode(mask,w,h,r){
  var inv=new Uint8Array(mask.length);
  for(var i=0;i<mask.length;i++) inv[i]=mask[i]?0:1;
  var d=dilate(inv,w,h,r), out=new Uint8Array(mask.length);
  for(i=0;i<mask.length;i++) out[i]=d[i]?0:1;
  return out;
}
function topComponents(mask,w,h,k){
  var label=new Int32Array(mask.length).fill(-1);
  var sizes=[],id=0;
  var stack=new Int32Array(mask.length);
  for(var start=0;start<mask.length;start++){
    if(!mask[start]||label[start]>=0) continue;
    var sp=0,size=0;
    stack[sp++]=start; label[start]=id;
    while(sp>0){
      var p=stack[--sp]; size++;
      var x=p%w, y=(p/w)|0;
      if(x>0   && mask[p-1] && label[p-1]<0){label[p-1]=id;stack[sp++]=p-1;}
      if(x<w-1 && mask[p+1] && label[p+1]<0){label[p+1]=id;stack[sp++]=p+1;}
      if(y>0   && mask[p-w] && label[p-w]<0){label[p-w]=id;stack[sp++]=p-w;}
      if(y<h-1 && mask[p+w] && label[p+w]<0){label[p+w]=id;stack[sp++]=p+w;}
    }
    sizes.push({id:id,size:size}); id++;
  }
  sizes.sort(function(a,b){return b.size-a.size;});
  return sizes.slice(0,k).map(function(e){
    var comp=new Uint8Array(mask.length);
    for(var i=0;i<mask.length;i++) comp[i]=label[i]===e.id?1:0;
    return {mask:comp, area:e.size};
  });
}
function largestComponent(mask,w,h){
  var label=new Int32Array(mask.length).fill(-1);
  var bestId=-1,bestSize=0,id=0;
  var stack=new Int32Array(mask.length);
  for(var start=0;start<mask.length;start++){
    if(!mask[start]||label[start]>=0) continue;
    var sp=0,size=0;
    stack[sp++]=start; label[start]=id;
    while(sp>0){
      var p=stack[--sp]; size++;
      var x=p%w, y=(p/w)|0;
      if(x>0   && mask[p-1] && label[p-1]<0){label[p-1]=id;stack[sp++]=p-1;}
      if(x<w-1 && mask[p+1] && label[p+1]<0){label[p+1]=id;stack[sp++]=p+1;}
      if(y>0   && mask[p-w] && label[p-w]<0){label[p-w]=id;stack[sp++]=p-w;}
      if(y<h-1 && mask[p+w] && label[p+w]<0){label[p+w]=id;stack[sp++]=p+w;}
    }
    if(size>bestSize){bestSize=size;bestId=id;}
    id++;
  }
  if(bestId<0) return null;
  var comp=new Uint8Array(mask.length);
  for(var i=0;i<mask.length;i++) comp[i]=label[i]===bestId?1:0;
  return {mask:comp, area:bestSize};
}
function fillHoles(mask,w,h){
  // flood latar dari tepi frame lewat piksel 0; 0 yang tak terjangkau = lubang
  var seen=new Uint8Array(mask.length);
  var stack=new Int32Array(mask.length), sp=0;
  function seed(p){ if(!mask[p]&&!seen[p]){seen[p]=1;stack[sp++]=p;} }
  for(var x=0;x<w;x++){ seed(x); seed((h-1)*w+x); }
  for(var y=0;y<h;y++){ seed(y*w); seed(y*w+w-1); }
  while(sp>0){
    var p=stack[--sp], px=p%w, py=(p/w)|0;
    if(px>0) seed(p-1); if(px<w-1) seed(p+1);
    if(py>0) seed(p-w); if(py<h-1) seed(p+w);
  }
  var out=new Uint8Array(mask.length), area=0;
  for(var i=0;i<mask.length;i++){ out[i]=(mask[i]||!seen[i])?1:0; area+=out[i]; }
  return {mask:out, area:area};
}
function convexHull(points){
  var pts=points.slice().sort(function(a,b){return a.x-b.x||a.y-b.y;});
  var uniq=[];
  pts.forEach(function(p){
    var last=uniq[uniq.length-1];
    if(!last||last.x!==p.x||last.y!==p.y) uniq.push(p);
  });
  if(uniq.length<3) return uniq;
  function cross(o,a,b){ return (a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x); }
  var lower=[],upper=[],i,p;
  for(i=0;i<uniq.length;i++){
    p=uniq[i];
    while(lower.length>=2&&cross(lower[lower.length-2],lower[lower.length-1],p)<=0) lower.pop();
    lower.push(p);
  }
  for(i=uniq.length-1;i>=0;i--){
    p=uniq[i];
    while(upper.length>=2&&cross(upper[upper.length-2],upper[upper.length-1],p)<=0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}
function simplifyToQuad(hull){
  var pts=hull.slice();
  function triArea(a,b,c){
    return Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2;
  }
  while(pts.length>4){
    var minI=0,minA=Infinity;
    for(var i=0;i<pts.length;i++){
      var a=pts[(i+pts.length-1)%pts.length], b=pts[i], c=pts[(i+1)%pts.length];
      var ar=triArea(a,b,c);
      if(ar<minA){minA=ar;minI=i;}
    }
    pts.splice(minI,1);
  }
  return pts;
}
function orderCorners(pts){
  var cx=0,cy=0;
  pts.forEach(function(p){cx+=p.x;cy+=p.y;});
  cx/=pts.length; cy/=pts.length;
  var sorted=pts.slice().sort(function(a,b){
    return Math.atan2(a.y-cy,a.x-cx)-Math.atan2(b.y-cy,b.x-cx);
  });
  // mulai dari sudut paling kiri-atas (x+y terkecil); urutan searah jarum jam dari TL
  var start=0,minS=Infinity;
  sorted.forEach(function(p,i){ if(p.x+p.y<minS){minS=p.x+p.y;start=i;} });
  var out=[];
  for(var i=0;i<4;i++) out.push(sorted[(start+i)%4]);
  // atan2 menaik = searah jarum jam di koordinat layar (y ke bawah): TL,TR,BR,BL
  return out;
}
function quadArea(c){
  var a=0;
  for(var i=0;i<4;i++){ var p=c[i],q=c[(i+1)%4]; a+=p.x*q.y-q.x*p.y; }
  return Math.abs(a)/2;
}
function quadDistance(a,b){
  var s=0;
  for(var i=0;i<4;i++) s+=Math.hypot(a[i].x-b[i].x,a[i].y-b[i].y);
  return s/4;
}
/* rapikan tiap tepi: cari puncak gradien di sepanjang normal, fit garis, iriskan */
function refineCorners(corners,w,h,grad){
  var diag=Math.hypot(w,h), search=Math.max(3,diag*0.018);
  var lines=[];
  for(var e=0;e<4;e++){
    var a=corners[e], b=corners[(e+1)%4];
    var ex=b.x-a.x, ey=b.y-a.y, len=Math.hypot(ex,ey)||1;
    var nx=-ey/len, ny=ex/len;
    var pts=[];
    var steps=Math.max(12,Math.floor(len/6));
    for(var s=0;s<=steps;s++){
      var t=0.06+0.88*(s/steps);
      var px=a.x+ex*t, py=a.y+ey*t;
      var bestOff=0,bestG=-1;
      for(var off=-search;off<=search;off+=1){
        var sx=Math.round(px+nx*off), sy=Math.round(py+ny*off);
        if(sx<1||sy<1||sx>=w-1||sy>=h-1) continue;
        var g=grad[sy*w+sx];
        if(g>bestG){bestG=g;bestOff=off;}
      }
      if(bestG>0.03) pts.push({x:px+nx*bestOff,y:py+ny*bestOff});
    }
    if(pts.length<6){ lines.push(null); continue; }
    // fit garis total least squares
    var mx=0,my=0;
    pts.forEach(function(p){mx+=p.x;my+=p.y;});
    mx/=pts.length; my/=pts.length;
    var sxx=0,syy=0,sxy=0;
    pts.forEach(function(p){
      var dx=p.x-mx,dy=p.y-my; sxx+=dx*dx; syy+=dy*dy; sxy+=dx*dy;
    });
    var theta=0.5*Math.atan2(2*sxy,sxx-syy);
    var dirx=Math.cos(theta), diry=Math.sin(theta);
    // pastikan arah garis sejalan tepi asli
    if(dirx*ex+diry*ey<0){dirx=-dirx;diry=-diry;}
    lines.push({x:mx,y:my,dx:dirx,dy:diry});
  }
  if(lines.some(function(l){return !l;})) return corners;
  var out=[];
  for(var i=0;i<4;i++){
    var l1=lines[(i+3)%4], l2=lines[i];
    var den=l1.dx*l2.dy-l1.dy*l2.dx;
    if(Math.abs(den)<1e-6) return corners;
    var t=((l2.x-l1.x)*l2.dy-(l2.y-l1.y)*l2.dx)/den;
    var p={x:l1.x+l1.dx*t, y:l1.y+l1.dy*t};
    if(Math.hypot(p.x-corners[i].x,p.y-corners[i].y)>diag*0.06) return corners;
    out.push(p);
  }
  return out;
}
function candidatesFromMask(mask,w,h,gray,grad,gradRef,rgba){
  var closed=erode(dilate(mask,w,h,2),w,h,2);       // closing: rapatkan teks
  var opened=dilate(erode(closed,w,h,1),w,h,1);     // opening: buang bintik
  var comps=topComponents(opened,w,h,4);
  var out=[];
  for(var i=0;i<comps.length;i++){
    var cand=candidateFromComponent(comps[i],w,h,gray,grad,gradRef,rgba);
    if(cand) out.push(cand);
  }
  return out;
}
function candidateFromComponent(comp,w,h,gray,grad,gradRef,rgba){
  var frac=comp.area/(w*h);
  if(frac<0.02||frac>0.99) return null;
  var filled=fillHoles(comp.mask,w,h);
  var fillFrac=filled.area/(w*h);
  if(fillFrac>0.995) return null;

  // titik ekstrem per baris/kolom sebagai masukan hull
  var pts=[],x,y;
  for(y=0;y<h;y++){
    var minX=-1,maxX=-1;
    for(x=0;x<w;x++) if(filled.mask[y*w+x]){ if(minX<0)minX=x; maxX=x; }
    if(minX>=0){ pts.push({x:minX,y:y}); pts.push({x:maxX,y:y}); }
  }
  for(x=0;x<w;x++){
    var minY=-1,maxY=-1;
    for(y=0;y<h;y++) if(filled.mask[y*w+x]){ if(minY<0)minY=y; maxY=y; }
    if(minY>=0){ pts.push({x:x,y:minY}); pts.push({x:x,y:maxY}); }
  }
  var hull=convexHull(pts);
  if(hull.length<4) return null;
  var quad=orderCorners(simplifyToQuad(hull));
  quad=refineCorners(quad,w,h,grad);
  quad=quad.map(function(p){
    return {x:Math.max(0,Math.min(w-1,p.x)), y:Math.max(0,Math.min(h-1,p.y))};
  });

  var qa=quadArea(quad), qFrac=qa/(w*h);
  if(qFrac<0.025||qFrac>0.995) return null;
  var diag=Math.hypot(w,h);
  var angles=[],edgeLens=[];
  for(var i=0;i<4;i++){
    var prev=quad[(i+3)%4], cur=quad[i], next=quad[(i+1)%4];
    var v1={x:prev.x-cur.x,y:prev.y-cur.y}, v2={x:next.x-cur.x,y:next.y-cur.y};
    var cosA=(v1.x*v2.x+v1.y*v2.y)/((Math.hypot(v1.x,v1.y)||1)*(Math.hypot(v2.x,v2.y)||1));
    angles.push(Math.acos(Math.max(-1,Math.min(1,cosA)))*180/Math.PI);
    edgeLens.push(Math.hypot(next.x-cur.x,next.y-cur.y));
  }
  if(Math.min.apply(null,edgeLens)<diag*0.045) return null;
  if(angles.some(function(a){return a<30||a>150;})) return null;

  // dukungan tepi: gradien di sepanjang keliling
  var edgeSum=0,edgeCnt=0,borderCnt=0;
  for(i=0;i<4;i++){
    var a=quad[i], b=quad[(i+1)%4];
    var steps=Math.max(16,Math.floor(Math.hypot(b.x-a.x,b.y-a.y)/3));
    for(var s=0;s<=steps;s++){
      var t=s/steps;
      var sx=Math.round(a.x+(b.x-a.x)*t), sy=Math.round(a.y+(b.y-a.y)*t);
      if(sx<=2||sy<=2||sx>=w-3||sy>=h-3){ borderCnt++; edgeCnt++; continue; }
      // ambil gradien maksimum di lingkungan 3x3 agar toleran 1px
      var g=0;
      for(var oy=-1;oy<=1;oy++) for(var ox=-1;ox<=1;ox++)
        g=Math.max(g,grad[(sy+oy)*w+sx+ox]);
      edgeSum+=Math.min(1,g/(0.55*gradRef)); edgeCnt++;
    }
  }
  var edgeScore=edgeCnt?edgeSum/edgeCnt:0;
  var borderTouch=edgeCnt?borderCnt/edgeCnt:0;

  // kontras dalam vs luar (kecerahan dan warna)
  var inSum=0,inCnt=0,inR=0,inG=0,inB=0;
  for(var v=0.12;v<=0.88;v+=0.08) for(var u=0.12;u<=0.88;u+=0.08){
    var top={x:quad[0].x+(quad[1].x-quad[0].x)*u, y:quad[0].y+(quad[1].y-quad[0].y)*u};
    var bot={x:quad[3].x+(quad[2].x-quad[3].x)*u, y:quad[3].y+(quad[2].y-quad[3].y)*u};
    var px2=Math.round(top.x+(bot.x-top.x)*v), py2=Math.round(top.y+(bot.y-top.y)*v);
    if(px2>=0&&py2>=0&&px2<w&&py2<h){
      inSum+=gray[py2*w+px2]; inCnt++;
      if(rgba){ var io=(py2*w+px2)*4; inR+=rgba[io]; inG+=rgba[io+1]; inB+=rgba[io+2]; }
    }
  }
  var cx=0,cy=0; quad.forEach(function(p){cx+=p.x;cy+=p.y;}); cx/=4;cy/=4;
  var outSum=0,outCnt=0,outR=0,outG=0,outB=0,off=diag*0.035;
  for(i=0;i<4;i++){
    var a2=quad[i], b2=quad[(i+1)%4];
    var ex=b2.x-a2.x, ey=b2.y-a2.y, len=Math.hypot(ex,ey)||1;
    var nx=-ey/len, ny=ex/len;
    var mx=(a2.x+b2.x)/2, my=(a2.y+b2.y)/2;
    if((mx+nx*off-cx)*nx+(my+ny*off-cy)*ny<0){nx=-nx;ny=-ny;}
    for(var s2=0.15;s2<=0.85;s2+=0.1){
      var qx=Math.round(a2.x+ex*s2+nx*off), qy=Math.round(a2.y+ey*s2+ny*off);
      if(qx>=0&&qy>=0&&qx<w&&qy<h){
        outSum+=gray[qy*w+qx]; outCnt++;
        if(rgba){ var oo=(qy*w+qx)*4; outR+=rgba[oo]; outG+=rgba[oo+1]; outB+=rgba[oo+2]; }
      }
    }
  }
  var contrast=(inCnt&&outCnt)?Math.abs(inSum/inCnt-outSum/outCnt)/255:0;
  var colorContrast=0;
  if(rgba&&inCnt&&outCnt){
    var drC=inR/inCnt-outR/outCnt, dgC=inG/inCnt-outG/outCnt, dbC=inB/inCnt-outB/outCnt;
    colorContrast=Math.sqrt(drC*drC+dgC*dgC+dbC*dbC)/(255*Math.sqrt(3));
  }
  var contrastScore=Math.min(1,Math.max(contrast/0.32, colorContrast/0.26));

  var fillRatio=Math.min(filled.area,qa)/Math.max(filled.area,qa);
  var fillScore=Math.max(0,1-Math.abs(1-fillRatio)*2.2);
  var angleScore=angles.reduce(function(acc,a){
    return acc+Math.max(0,1-Math.abs(a-90)/65);
  },0)/4;
  var areaScore=qFrac<0.12 ? qFrac/0.12 : (qFrac>0.88 ? Math.max(0.15,1-(qFrac-0.88)*6) : 1);
  var holeRatio=filled.area>0 ? (filled.area-comp.area)/filled.area : 0;
  var bgPenalty=(borderTouch>0.45&&holeRatio>0.02) ? Math.min(0.25,holeRatio*2.5) : 0;

  var score=0.30*edgeScore+0.25*fillScore+0.20*contrastScore+0.15*angleScore+0.10*areaScore-bgPenalty;
  return {corners:quad, score:score,
    debug:{edge:+edgeScore.toFixed(2),fill:+fillScore.toFixed(2),
      contrast:+contrastScore.toFixed(2),angle:+angleScore.toFixed(2),
      area:+qFrac.toFixed(2),border:+borderTouch.toFixed(2),hole:+holeRatio.toFixed(3),
      score:+score.toFixed(3)}};
}
