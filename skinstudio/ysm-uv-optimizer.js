// Adapted from MCNeteaseDevs/UV-Optimizer (Apache-2.0, see UV-Optimizer.LICENSE): typed-array sampling, bounded packing and SkinStudio UV output.
function createYsmOptimizer() {
    'use strict';

    const defaults = {
        gap:0, padding:0, similarity:90, ignoreEffectPixelPercent:1, downsizeThreshold:90,
        checkFlip:true, square:true, onlyRearrange:false, fit:true
    };

    function sample(image, x, y, w, h, width, height) {
        const data = new Uint8ClampedArray(width*height*4);
        const src = new Uint32Array(image.data.buffer,image.data.byteOffset,image.data.length/4);
        const dst = new Uint32Array(data.buffer);
        for (let j=0; j<height; j++) {
            const row = Math.max(0,Math.min(image.height-1,Math.floor(y+(j+0.5)*h/height)));
            for (let i=0; i<width; i++) {
                const col = Math.max(0,Math.min(image.width-1,Math.floor(x+(i+0.5)*w/width)));
                dst[j*width+i] = src[row*image.width+col];
            }
        }
        return {data,width,height};
    }

    function resize(image,width,height) {
        return sample(image,0,0,image.width,image.height,width,height);
    }

    function similar(a,b,threshold,flip) {
        const {width,height,data} = a;
        const other = b.data;
        let remaining = Math.floor(width*height*(100-threshold)/100);
        for (let y=0; y<height; y++) {
            let j = ((flip&2) ? height-1-y : y)*width;
            for (let x=0; x<width; x++) {
                const src = (y*width+x)*4;
                const dst = (j+((flip&1) ? width-1-x : x))*4;
                for (let c=0;c<4;c++) {
                    if (Math.abs(data[src+c]-other[dst+c]) <= 1) continue;
                    if (--remaining < 0) return false;
                    break;
                }
            }
        }
        return true;
    }

    function optimizeSize(original,options) {
        if (options.onlyRearrange) return original;
        let valid = 0;
        for (let i=3;i<original.data.length;i+=4) if (original.data[i]) valid++;
        if (valid*100 < options.ignoreEffectPixelPercent*original.width*original.height) {
            return {data:new Uint8ClampedArray(4),width:1,height:1};
        }
        let best = original;
        while (best.width>1 || best.height>1) {
            const smaller = resize(original,Math.max(1,best.width>>1),Math.max(1,best.height>>1));
            const restored = resize(smaller,original.width,original.height);
            if (!similar(original,restored,options.downsizeThreshold,0)) break;
            best = smaller;
        }
        return best;
    }

    function groupFaces(tiles,options,factor) {
        const bySize = new Map();
        const groups = [];
        for (const tile of tiles) {
            let image = tile.image;
            if (factor<1) {
                const w = Math.max(1,Math.floor(image.width*factor));
                const h = Math.max(1,Math.floor(image.height*factor));
                if (w!==image.width || h!==image.height) image = resize(image,w,h);
            }
            const key = image.width+':'+image.height;
            if (!bySize.has(key)) bySize.set(key,[]);
            const candidates = bySize.get(key);
            let match = null, flip = 0;
            if (!options.onlyRearrange) {
                search: for (const candidate of candidates) {
                    const maxFlip = options.checkFlip ? 3 : 0;
                    for (let mask=0; mask<=maxFlip; mask++) {
                        if (((mask&1) && image.width===1) || ((mask&2) && image.height===1)) continue;
                        if (similar(image,candidate.image,options.similarity,mask)) {
                            match = candidate;
                            flip = mask;
                            break search;
                        }
                    }
                }
            }
            if (!match) {
                const width = image.width+2*options.padding, height = image.height+2*options.padding;
                match = {image,width,height};
                candidates.push(match);
                groups.push(match);
            }
            tile.group = match;
            tile.flip = flip;
        }
        return groups.sort((a,b)=>b.width*b.height-a.width*a.height);
    }

    // Splitting every intersecting free rectangle keeps the bottom-left packer from reusing occupied pixels.
    function pack(groups,width,height,gap) {
        let free = [{x:0,y:0,right:width,bottom:height}];
        for (const group of groups) {
            const w = group.width+gap, h = group.height+gap;
            let best = null;
            for (const r of free) {
                if (r.x+w>r.right || r.y+h>r.bottom) continue;
                if (!best || r.y<best.y || (r.y===best.y && r.x<best.x)) best = r;
            }
            if (!best) return false;
            const {x,y} = best;
            group.x = x;
            group.y = y;
            const next = [];
            for (const r of free) {
                if (x>=r.right || x+w<=r.x || y>=r.bottom || y+h<=r.y) {
                    next.push(r);
                    continue;
                }
                if (x>r.x) next.push({...r,right:x});
                if (y>r.y) next.push({...r,bottom:y});
                if (x+w<r.right) next.push({...r,x:x+w});
                if (y+h<r.bottom) next.push({...r,y:y+h});
            }
            free = next.filter((r,i)=>!next.some((s,j)=>j!==i && r.x>=s.x && r.y>=s.y && r.right<=s.right && r.bottom<=s.bottom &&
                (j<i || r.x!==s.x || r.y!==s.y || r.right!==s.right || r.bottom!==s.bottom)));
        }
        return true;
    }

    function layout(groups,limit,options) {
        const area = groups.reduce((a,g)=>a+(g.width+options.gap)*(g.height+options.gap),0);
        let w = options.square ? limit : 16, h = w;
        while (w<=limit && h<=limit) {
            if (area<=w*h && pack(groups,w,h,options.gap)) return {width:w,height:h};
            if (w===h) w *= 2;
            else h *= 2;
        }
        return null;
    }

    function atlas(groups,size,padding) {
        const data = new Uint8ClampedArray(size.width*size.height*4);
        for (const {image,x,y} of groups) {
            const stride = image.width*4;
            for (let row=0;row<image.height;row++) {
                const offset = ((y+padding+row)*size.width+x+padding)*4;
                data.set(image.data.subarray(row*stride,(row+1)*stride),offset);
            }
        }
        return {...size,data};
    }

    function remap(face,tile,size,padding) {
        const {group,flip} = tile;
        const uvs = face.uvs.map(([u,v]) => {
            const right = (u>tile.midU) !== !!(flip&1);
            const bottom = (v<tile.midV) !== !!(flip&2);
            return [(group.x+padding+(right ? group.image.width : 0))/size.width,
                1-(group.y+padding+(bottom ? group.image.height : 0))/size.height];
        });
        return {...face,uvs};
    }

    function optimize(image,mesh,selected,limit,settings={}) {
        const options = {...defaults,...settings};
        if (![64,128].includes(limit)) throw new Error('请选择 64 或 128 的贴图上限');
        const tiles = [], cache = new Map(), mapping = new Map();
        let pixels = 0;
        for (const part of mesh) {
            if (!selected.has(part.index)) continue;
            for (const face of part.faces) {
                const us = face.uvs.map(p=>p[0]), vs = face.uvs.map(p=>p[1]);
                const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
                const key = [u0,u1,v0,v1].join(':');
                let tile = cache.get(key);
                if (!tile || options.onlyRearrange) {
                    const w = (u1-u0)*image.width, h = (v1-v0)*image.height;
                    const width = Math.max(1,Math.round(w)), height = Math.max(1,Math.round(h));
                    pixels += width*height;
                    if (!Number.isFinite(pixels) || pixels>16777216) throw new Error('逐面 UV 采样范围过大，请检查模型尺寸或减少分组。');
                    const original = sample(image,u0*image.width,(1-v1)*image.height,w,h,width,height);
                    tile = {image:optimizeSize(original,options),midU:(u0+u1)/2,midV:(v0+v1)/2};
                    cache.set(key,tile);
                    tiles.push(tile);
                }
                mapping.set(face,tile);
            }
        }
        let factor = 1;
        while (true) {
            const groups = groupFaces(tiles,options,factor);
            const size = layout(groups,limit,options);
            if (size) {
                const output = mesh.map(part=>!selected.has(part.index) ? part : {...part,
                    faces:part.faces.map(face=>remap(face,mapping.get(face),size,options.padding))});
                return {mesh:output,image:atlas(groups,size,options.padding),groups:groups.length,faces:mapping.size,reduced:factor<1};
            }
            if (!options.fit || options.onlyRearrange || groups.every(g=>g.image.width===1 && g.image.height===1)) {
                throw new Error(`当前参数无法装入 ${limit}×${limit}。请减少间隙或内边距、允许进一步缩小，或改用更大尺寸。`);
            }
            factor *= 0.85;
        }
    }

    return {optimize,defaults};
}

const YsmOptimizer = createYsmOptimizer();

function runYsmOptimizer(image, mesh, selected, size, settings, complete, fail) {
    function process(event) {
        const {image,mesh,size,settings} = event.data;
        try {
            const selected = new Set(mesh.map(p=>p.index));
            const result = createYsmOptimizer().optimize(image,mesh,selected,size,settings);
            self.postMessage(result,[result.image.data.buffer]);
        } catch (error) {
            self.postMessage({error:error.message});
        }
    }
    // A local blob also works when the editor is opened over file://.
    const url = URL.createObjectURL(new Blob([createYsmOptimizer.toString(),'\nself.onmessage = ',process.toString()],{type:'text/javascript'}));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onerror = () => fail('压缩线程启动失败，请切回不压缩或重试。');
    worker.onmessage = ({data}) => {
        if (data.error) return fail(data.error);
        const remapped = new Map(data.mesh.map(part=>[part.index,part.faces]));
        const output = mesh.map(part => {
            const faces = remapped.get(part.index);
            if (!faces) return part;
            return {...part,faces:part.faces.map((face,i)=>({...face,uvs:faces[i].uvs}))};
        });
        complete({...data,mesh:output});
    };
    const visible = mesh.filter(p=>selected.has(p.index)).map(p=>({index:p.index,faces:p.faces.map(({uvs})=>({uvs}))}));
    worker.postMessage({image,mesh:visible,size,settings});
    return worker;
}
