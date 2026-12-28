const YSM_REFERENCE_FACES = [[0,1,3,2],[5,4,6,7],[1,5,7,3],[4,0,2,6],[2,3,7,6],[4,5,1,0]];

class YsmPreview extends Renderer {
    constructor(canvas, onPick) {
        const gl = canvas.getContext('webgl', {antialias:false, alpha:false});
        if (!gl) throw new Error('无法初始化 WebGL 模型预览');
        super(canvas,gl);
        this.pickingLocation = gl.getUniformLocation(this.program,'uPicking');
        this.referenceLocation = gl.getUniformLocation(this.program,'uReference');
        gl.disable(gl.DITHER);
        this.bgColor = [0.88,0.89,0.92,1];
        this.pointers = new Map();
        this.showReference = true;
        this.reference = null;
        this.referencePromise = null;
        this.referenceUVs = [];
        this.bindGestures(onPick);
        this.observer = new ResizeObserver(()=>this.resize());
        this.observer.observe(canvas);
    }

    clear() {
        this.pointers.clear();
        this.ranges = [];
        this.modelRanges = [];
        this.referenceRanges = [];
        this.setModel(null);
        this.setTexture(null);
        this.draw();
    }

    async ensureReference() {
        if (this.referencePromise) return this.referencePromise;
        this.referencePromise = (async () => {
            const text = window.YSM_STEVE_OBJ || await (async () => {
                const response = await fetch('steve.obj');
                if (!response.ok) throw new Error(`无法读取 Steve 参考模型 (${response.status})`);
                return response.text();
            })();
            const image = new Image();
            image.src = window.YSM_STEVE_TEXTURE || 'steve.png';
            await image.decode();
            const model = ObjModel.parse(text);
            if (!model.objects.length || !model.indices.length) throw new Error('Steve 参考模型没有可渲染的面');
            return this.reference = {model,image};
        })().catch(error => {
            this.referencePromise = null;
            console.warn('Steve 参考模型加载失败，将使用内置几何体。',error);
            return null;
        });
        return this.referencePromise;
    }

    async load(mesh, image, selected, headIndex) {
        await this.ensureReference();
        this.visible = selected;
        this.headIndex = headIndex;
        this.picked = null;
        this.referenceUVs = [];
        const positions = [], uvs = [];
        this.modelRanges = mesh.map(part => {
            const start = positions.length / 3;
            const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
            for (const face of part.faces) {
                for (const i of [0,1,2,0,2,3]) {
                    const point = face.vertices[i];
                    positions.push(...point);
                    uvs.push(0,0);
                    for (let j=0; j<3; j++) {
                        min[j] = Math.min(min[j],point[j]);
                        max[j] = Math.max(max[j],point[j]);
                    }
                }
            }
            return {index:part.index,target:part.target,min,max,start,count:positions.length/3-start};
        });
        this.modelVertexCount = positions.length / 3;
        this.referenceRanges = this.createSteveReference(this.modelRanges,positions,uvs);
        this.ranges = [...this.modelRanges,...this.referenceRanges];
        this.setModel({getVertexCount:()=>positions.length/3, createVertexArray:()=>positions, createUVArray:()=>uvs});
        this.updateTexture(mesh,image);
        this.fit();
    }

    createSteveReference(modelRanges, positions, uvs) {
        const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
        for (const range of modelRanges) for (let i=0;i<3;i++) {
            min[i] = Math.min(min[i],range.min[i]);
            max[i] = Math.max(max[i],range.max[i]);
        }
        if (this.reference?.model) {
            const model = this.reference.model;
            const referenceMin = [Infinity,Infinity,Infinity], referenceMax = [-Infinity,-Infinity,-Infinity];
            for (const point of model.vertexData) for (let i=0;i<3;i++) {
                referenceMin[i] = Math.min(referenceMin[i],point[i]);
                referenceMax[i] = Math.max(referenceMax[i],point[i]);
            }
            const gap = Math.max(10,(max[0]-min[0])*0.25);
            const offset = [max[0]+gap-referenceMin[0],min[1]-referenceMin[1],(min[2]+max[2]-referenceMin[2]-referenceMax[2])/2];
            const ranges = [];
            for (const object of model.objects) {
                const start = positions.length/3;
                const boundsMin = [Infinity,Infinity,Infinity], boundsMax = [-Infinity,-Infinity,-Infinity];
                for (let faceIndex=object.start; faceIndex<object.end; faceIndex++) {
                    const face = model.indices[faceIndex];
                    const triangles = face.length === 4 ? [0,1,2,0,2,3] : face.flatMap((_,i)=>i ? [0,i,i+1] : []);
                    for (const corner of triangles) {
                        const index = face[corner];
                        const point = model.vertexData[index[0]].map((value,i)=>value+offset[i]);
                        const uv = model.uvData[index[2]] || [0,0];
                        positions.push(...point);
                        uvs.push(0,0);
                        this.referenceUVs.push(uv[0],1-uv[1]);
                        for (let axis=0;axis<3;axis++) {
                            boundsMin[axis] = Math.min(boundsMin[axis],point[axis]);
                            boundsMax[axis] = Math.max(boundsMax[axis],point[axis]);
                        }
                    }
                }
                if (positions.length/3 === start) continue;
                ranges.push({index:null,target:'reference',reference:true,object:object.name,min:boundsMin,max:boundsMax,
                    start,count:positions.length/3-start});
            }
            const anchor = this.addReferenceAnchor(positions,uvs,ranges,offset,24);
            if (anchor) ranges.push(anchor);
            return ranges;
        }
        return this.createFallbackReference(min,max,positions,uvs);
    }

    addReferenceAnchor(positions, uvs, ranges, offset, y) {
        const point = [offset[0],offset[1]+y,offset[2]];
        const size = 0.7;
        const corners = [
            [point[0]-size,point[1],point[2]-size],[point[0]+size,point[1],point[2]-size],
            [point[0]+size,point[1]+size*2,point[2]-size],[point[0]-size,point[1]+size*2,point[2]-size],
            [point[0]-size,point[1],point[2]+size],[point[0]+size,point[1],point[2]+size],
            [point[0]+size,point[1]+size*2,point[2]+size],[point[0]-size,point[1]+size*2,point[2]+size]
        ];
        const start = positions.length/3;
        const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
        for (const face of YSM_REFERENCE_FACES) for (const i of [0,1,2,0,2,3]) {
            const value = corners[face[i]];
            positions.push(...value);
            uvs.push(0,0);
            this.referenceUVs.push(0.5,0.5);
            for (let axis=0;axis<3;axis++) {
                min[axis] = Math.min(min[axis],value[axis]);
                max[axis] = Math.max(max[axis],value[axis]);
            }
        }
        return {index:null,target:'reference',reference:true,anchor:true,min,max,start,count:positions.length/3-start};
    }

    createFallbackReference(min, max, positions, uvs) {
        const gap = Math.max(10,(max[0]-min[0])*0.25);
        const offset = [max[0]+gap+8,min[1],(min[2]+max[2])/2];
        const boxes = [
            {min:[-4,24,-4],size:[8,8,8]},{min:[-4,12,-2],size:[8,12,4]},
            {min:[-8,12,-2],size:[4,12,4]},{min:[4,12,-2],size:[4,12,4]},
            {min:[-4,0,-2],size:[4,12,4]},{min:[0,0,-2],size:[4,12,4]}
        ];
        const ranges = [];
        for (const box of boxes) {
            const [x,y,z] = box.min, [w,h,d] = box.size;
            const points = [[x+w,y,z],[x,y,z],[x,y+h,z],[x+w,y+h,z],[x,y,z+d],[x+w,y,z+d],[x+w,y+h,z+d],[x,y+h,z+d]]
                .map(point => point.map((value,i)=>value+offset[i]));
            const start = positions.length/3;
            const boundsMin = [Infinity,Infinity,Infinity], boundsMax = [-Infinity,-Infinity,-Infinity];
            for (const corners of YSM_REFERENCE_FACES) for (const i of [0,1,2,0,2,3]) {
                const value = points[corners[i]];
                positions.push(...value);
                uvs.push(0,0);
                this.referenceUVs.push(0.5,0.5);
                for (let axis=0;axis<3;axis++) {
                    boundsMin[axis] = Math.min(boundsMin[axis],value[axis]);
                    boundsMax[axis] = Math.max(boundsMax[axis],value[axis]);
                }
            }
            ranges.push({index:null,target:'reference',reference:true,min:boundsMin,max:boundsMax,start,count:positions.length/3-start});
        }
        return ranges;
    }
    updateTexture(mesh,image) {
        const modelWidth = image.naturalWidth || image.width;
        const modelHeight = image.naturalHeight || image.height;
        const referenceImage = this.reference?.image;
        const referenceWidth = referenceImage ? (referenceImage.naturalWidth || referenceImage.width) : modelWidth;
        const referenceHeight = referenceImage ? (referenceImage.naturalHeight || referenceImage.height) : modelHeight;
        const width = modelWidth + referenceWidth;
        const height = Math.max(modelHeight,referenceHeight);
        const atlas = document.createElement('canvas');
        atlas.width = width;
        atlas.height = height;
        const context = atlas.getContext('2d');
        context.imageSmoothingEnabled = false;
        context.drawImage(image,0,0);
        if (referenceImage) context.drawImage(referenceImage,modelWidth,0);
        const uv = [];
        for (const part of mesh) for (const face of part.faces) {
            for (const i of [0,1,2,0,2,3]) {
                uv.push(face.uvs[i][0]*modelWidth/width,(1-face.uvs[i][1])*modelHeight/height);
            }
        }
        for (let i=0;i<this.referenceUVs.length;i+=2) {
            uv.push((modelWidth+this.referenceUVs[i]*referenceWidth)/width,this.referenceUVs[i+1]*referenceHeight/height);
        }
        const gl = this.context;
        gl.bindBuffer(gl.ARRAY_BUFFER,this.uvBuffer);
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(uv),gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER,null);
        this.setTexture(atlas);
        if (this.view) this.draw();
    }

    frame(ranges) {
        const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
        for (const r of ranges) for (let i=0;i<3;i++) {
            min[i] = Math.min(min[i],r.min[i]);
            max[i] = Math.max(max[i],r.max[i]);
        }
        const size = vec3.sub([],max,min);
        return {center:vec3.lerp([],min,max,0.5),width:Math.max(0.01,size[0]),height:Math.max(0.01,size[1]),
            depth:Math.max(1,vec3.length(size)), yaw:0, pitch:0, zoom:1, x:0, y:0};
    }

    fit(face = false) {
        const visible = this.modelRanges.filter(r => this.visible.has(r.index));
        let focus = face ? this.modelRanges.filter(r=>r.index === this.headIndex) : [...visible,...this.referenceRanges];
        if (face && !focus.length) focus = visible.filter(r => r.target === 'head');
        this.view = this.frame(focus.length ? focus : this.ranges);
        this.view.depth = this.frame(this.ranges).depth;
        this.resize();
    }

    resize() {
        const {canvas} = this;
        if (!this.hasModel || !canvas.clientWidth || !canvas.clientHeight) return;
        const ratio = Math.min(window.devicePixelRatio || 1,2);
        const width = Math.round(canvas.clientWidth*ratio), height = Math.round(canvas.clientHeight*ratio);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        this.draw();
    }

    createMatrix() {
        const v = this.view;
        const aspect = this.canvas.width / this.canvas.height;
        const scale = 1.76*v.zoom / Math.max(v.height,v.width/aspect);
        const m = mat4.create();
        mat4.translate(m,m,[v.x,v.y,0]);
        mat4.scale(m,m,[-scale/aspect,scale,0.95/v.depth]);
        mat4.rotateX(m,m,v.pitch);
        mat4.rotateY(m,m,v.yaw);
        return mat4.translate(m,m,vec3.negate([],v.center));
    }

    drawMesh() {
        const gl = this.context;
        gl.uniform1i(this.pickingLocation,this.picking ? 1 : 0);
        for (const range of this.ranges) {
            if (range.reference) {
                if (this.picking || !this.showReference) continue;
                gl.uniform1i(this.pickingLocation,0);
                gl.uniform1i(this.referenceLocation,1);
                gl.uniform4f(this.colorLocation,range.anchor ? 0.95 : 0.48,range.anchor ? 0.62 : 0.55,range.anchor ? 0.18 : 0.68,1);
            } else {
                if (!this.visible.has(range.index)) continue;
                gl.uniform1i(this.referenceLocation,0);
                if (this.picking) {
                    const id = range.index+1;
                    gl.uniform4f(this.colorLocation,(id&255)/255,((id>>8)&255)/255,((id>>16)&255)/255,1);
                } else if (range.index === this.picked) gl.uniform4f(this.colorLocation,0.62,0.82,1.3,1);
                else gl.uniform4f(this.colorLocation,1,1,1,1);
            }
            gl.drawArrays(gl.TRIANGLES,range.start,range.count);
        }
    }

    thumbnail(indices) {
        const canvas = document.createElement('canvas');
        canvas.width = 124;
        canvas.height = 72;
        const visible = this.visible, view = this.view, showReference = this.showReference;
        this.visible = new Set(indices);
        this.showReference = false;
        const ranges = this.modelRanges.filter(r=>this.visible.has(r.index));
        if (ranges.length) {
            this.view = this.frame(ranges);
            if (this.canvas.width !== canvas.width) this.canvas.width = canvas.width;
            if (this.canvas.height !== canvas.height) this.canvas.height = canvas.height;
            this.draw();
            canvas.getContext('2d').drawImage(this.canvas,0,0);
        }
        this.view = view;
        this.visible = visible;
        this.showReference = showReference;
        return canvas;
    }

    highlight(index) {
        this.picked = index;
        this.draw();
    }

    pickAt(x,y) {
        const gl = this.context;
        const rect = this.canvas.getBoundingClientRect();
        const px = Math.floor((x-rect.left)*this.canvas.width/rect.width);
        const py = this.canvas.height-1-Math.floor((y-rect.top)*this.canvas.height/rect.height);
        if (px<0 || py<0 || px>=this.canvas.width || py>=this.canvas.height) return null;
        const bg = this.bgColor;
        this.picking = true;
        this.bgColor = [0,0,0,1];
        this.draw();
        const pixel = new Uint8Array(4);
        gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        this.bgColor = bg;
        this.picking = false;
        const id = pixel[0] | (pixel[1]<<8) | (pixel[2]<<16);
        return id ? id-1 : null;
    }

    zoomBy(factor, x = 0, y = 0) {
        const v = this.view;
        const zoom = Math.max(0.15,Math.min(40,v.zoom*factor));
        v.x = x+(v.x-x)*zoom/v.zoom;
        v.y = y+(v.y-y)*zoom/v.zoom;
        v.zoom = zoom;
        this.draw();
    }

    bindGestures(onPick) {
        const {canvas,pointers} = this;
        const local = (x,y) => {
            const r = canvas.getBoundingClientRect();
            return [2*(x-r.left)/r.width-1,1-2*(y-r.top)/r.height];
        };
        canvas.oncontextmenu = e => e.preventDefault();
        canvas.addEventListener('wheel',e=>{
            e.preventDefault();
            this.zoomBy(Math.exp(-Math.sign(e.deltaY)*0.15),...local(e.clientX,e.clientY));
        },{passive:false});
        canvas.onpointerdown = e => {
            if (pointers.size >= 2) return;
            canvas.setPointerCapture(e.pointerId);
            pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button !== 0 || e.shiftKey,drag:false});
            if (pointers.size > 1) for (const p of pointers.values()) p.drag = true;
        };
        canvas.onpointermove = e => {
            const p = pointers.get(e.pointerId);
            if (!p) return;
            const dx = e.clientX-p.x, dy = e.clientY-p.y;
            if (!p.drag && Math.hypot(dx,dy)<4) return;
            p.drag = true;
            const v = this.view;
            if (pointers.size === 2) {
                const other = [...pointers.values()].find(q=>q!==p);
                const old = Math.hypot(p.x-other.x,p.y-other.y);
                const distance = Math.hypot(e.clientX-other.x,e.clientY-other.y);
                v.x += dx/canvas.clientWidth;
                v.y -= dy/canvas.clientHeight;
                this.zoomBy(Math.max(1,distance)/Math.max(1,old),...local((e.clientX+other.x)/2,(e.clientY+other.y)/2));
            } else {
                if (p.pan || this.panMode) {
                    v.x += 2*dx/canvas.clientWidth;
                    v.y -= 2*dy/canvas.clientHeight;
                } else {
                    v.yaw += dx*0.01;
                    v.pitch = Math.max(-Math.PI/2,Math.min(Math.PI/2,v.pitch-dy*0.01));
                }
                this.draw();
            }
            p.x = e.clientX;
            p.y = e.clientY;
        };
        canvas.onpointerup = e => {
            const p = pointers.get(e.pointerId);
            pointers.delete(e.pointerId);
            if (p && !p.pan && !p.drag) onPick(this.pickAt(e.clientX,e.clientY));
        };
        canvas.onpointercancel = canvas.onlostpointercapture = e => pointers.delete(e.pointerId);
    }
}
