(function (global) {
    'use strict';

    const faces = {
        north: [0, 1, 3, 2], south: [5, 4, 6, 7],
        east: [1, 5, 7, 3], west: [4, 0, 2, 6],
        up: [2, 3, 7, 6], down: [4, 5, 1, 0]
    };
    const optional = /^(scene|xuanze|suliaoyi|mbung|nengliang|beijin|sbowduckfix|zzz|whaleballoon\d*|snowboard|snowduck|(?:left|right)(?:snowball|shovel)|gun|shotgun\d*|rifle|pistol|sword|dao\d*|daoguang|spectacles|chair|elytra|particle|effect|camera|molang\d*)$/;
    const limb = /^(left|right)(arm|forearm|upperarm|lowerarm|hand|item|leg|upperleg|lowerleg|foot)$/;
    const standaloneLeg = /^(?:leg|upperleg|lowerleg)\d*$/;
    const skirtLike = /(?:skirt|dress|robe|tunic|apron|downbody|lowerbody|dressbottom|skirtbottom|裙|裙摆|裙子|衣摆)/;
    const key = name => String(name || '').trim().toLowerCase().replace(/[\s_.-]/g, '');
    const zero = [0, 0, 0];
    const flip = ([x,y,z] = zero) => [-x, y, z];
    const transform = (point, matrix) => vec3.transformMat4([], point, matrix);

    function cubeUV(cube, bone) {
        const [x,y,z] = cube.size.map(Math.floor);
        if (!Array.isArray(cube.uv)) return cube.uv || {};
        const [u,v] = cube.uv;
        const rects = {
            east: [0,z,z,y], west: [z+x,z,z,y], north: [z,z,x,y],
            south: [2*z+x,z,x,y], up: [z,0,x,z], down: [z+x,z,x,-z]
        };
        const mirror = cube.mirror ?? bone.mirror;
        if (mirror) [rects.east, rects.west] = [rects.west, rects.east];
        const mappings = {};
        for (const [name,[a,b,w,h]] of Object.entries(rects)) {
            mappings[name] = {uv: [u+a+(mirror ? w : 0),v+b], uv_size: [mirror ? -w : w,h]};
        }
        return mappings;
    }

    function prepareUV(geometry) {
        let boxes = 0, fixed = 0;
        for (const bone of geometry.bones) for (const cube of bone.cubes || []) {
            if (Array.isArray(cube.uv)) boxes++;
            const raw = cubeUV(cube,bone);
            cube.uv = {};
            for (const name of Object.keys(faces)) {
                const face = raw[name];
                if (!face) continue;
                const [u,v] = face.uv;
                const [w,h] = face.uv_size || [0,0];
                // The fixer normalizes signed sizes. Preserve their original sampling direction separately.
                const rect = {uv:[u+Math.min(0,w),v+Math.min(0,h)], uv_size:[w,h],
                    flipU:w<0, flipV:h<0, uv_rotation:face.uv_rotation};
                if (UVFixer.fixUV(rect)) fixed++;
                cube.uv[name] = rect;
            }
        }
        return {boxes,fixed};
    }

    function uvCorners(face, width, height) {
        const [u,v] = face.uv;
        const [w,h] = face.uv_size;
        const turns = Math.round((Number(face.uv_rotation) || 0) / 90);
        const corners = [[1,1],[0,1],[0,0],[1,0]];
        return corners.map((_, i) => {
            const [a,b] = corners[(i - turns) & 3];
            return [(u + (face.flipU ? 1-a : a)*w) / width, 1 - (v + (face.flipV ? 1-b : b)*h) / height];
        });
    }

    function around(parent, {pivot, rotation}) {
        if (!rotation || !rotation.some(Number)) return parent;
        const p = flip(pivot);
        const [x,y,z] = rotation.map(v => v * Math.PI / 180);
        const m = mat4.translate(mat4.create(), parent, p);
        mat4.rotateZ(m,m,z);
        mat4.rotateY(m,m,-y);
        mat4.rotateX(m,m,-x);
        return mat4.translate(m,m,vec3.negate([],p));
    }

    function skeleton(geometry) {
        const bones = geometry.bones.map((source, index) => ({
            index, source, name: String(source.name || `bone_${index}`), key: key(source.name),
            cubeCount: source.cubes?.length || 0
        }));
        const names = new Map(bones.map(b => [b.name, b]));
        const keys = new Map(bones.map(b => [b.key,b]));
        const identity = mat4.create();
        function resolve(bone) {
            if (bone.matrix) return;
            if (bone.visiting) throw new Error('模型骨骼存在循环父子关系');
            bone.visiting = true;
            const {source, key: name} = bone;
            const parent = source.parent && (names.get(source.parent) || keys.get(key(source.parent)));
            if (parent) resolve(parent);
            bone.parent = parent || null;
            bone.matrix = around(parent?.matrix || identity, source);
            const match = name.match(limb);
            const isStandaloneLeg = standaloneLeg.test(name);
            const isSkirt = skirtLike.test(name);
            if (isSkirt) {
                bone.isSkirt = true;
                bone.target = 'body';
            } else if (match) {
                bone.target = match[1] + (/leg|foot/.test(match[2]) ? 'Leg' : 'Arm');
            } else if (isStandaloneLeg) {
                bone.target = parent?.target === 'rightLeg' ? 'rightLeg' : 'leftLeg';
            } else if (name === 'head' || /^head\d+$/.test(name) || (!keys.has('head') && name === 'allhead')) bone.target = 'head';
            else if (/^(allhead|allbody|mhead|mbody|bozi|neck|body|torso|waist|hip|root)$/.test(name)) bone.target = 'body';
            else if (parent?.isSkirt) {
                bone.isSkirt = true;
                bone.target = 'body';
            } else bone.target = parent?.target || 'body';
            bone.optional = optional.test(name) || !!parent?.optional;
            delete bone.visiting;
        }
        bones.forEach(resolve);
        return {geometry, bones, keys};
    }

    const expressionLabels = new Map(Object.entries({
        catmouth:'猫嘴', huyamouth:'虎牙', xiaozui:'小嘴', zhengchangzui:'常态',
        biyan:'闭眼', bigeye:'睁大眼', kuqi:'哭泣', kuyaxi:'泪眼', deadface:'失神',
        lianhong:'脸红', meimaobq:'眉形', yingchenglian:'脸部阴影', v:'眯眼'
    }));

    function expressionKind(bone) {
        const name = bone.key;
        if (/(?:mouth|zui|嘴型?|口型)\d*$/.test(name)) return 'mouth';
        const eyeExpression = /^(?:eyes?|headeyes|tzeyes|eye(?:shape|form|type|expression)?|(?:eyes?|eye)(?:shape|form|type))[a-z\d]*$/.test(name) &&
            !/^(?:eyelid|eyebrow|eyebase|eyeball|eyelash|eyelight|eyedot|eyepupil|eyeiris|eyesbase|eyeslight|eyesdot|eyeoutline|eyewhite)$/.test(name);
        if (eyeExpression || /^(?:眼睛|眼型|眼神|biyan|bigeye|kuqi|kuyaxi|deadface)\d*$/.test(name) || bone.name === '_V_') return 'eyes';
        if (/^(?:emoji|expression|表情|face\d+|lianhong|yingchenglian)\d*$/.test(name)) return 'effect';
        if (name === 'meimaobq') return 'brows';
        return null;
    }

    function expressionGroups(bones) {
        const groups = [];
        for (const [kind,label] of Object.entries({mouth:'嘴型',eyes:'眼神',effect:'面部表情',brows:'眉形'})) {
            const roots = new Map();
            for (const bone of bones) {
                if (!bone.cubeCount) continue;
                for (let root = bone; root; root = root.parent) {
                    const owner = expressionKind(root);
                    if (!owner) continue;
                    if (owner !== kind) break;
                    if (!roots.has(root)) roots.set(root, {root,indices:[]});
                    roots.get(root).indices.push(bone.index);
                    break;
                }
            }
            const options = [...roots.values()];
            if (!options.length || (kind === 'eyes' && options.length === 1 && /^eyes?$/.test(options[0].root.key))) continue;
            const rank = ({root}) => {
                if (/^(mouth|嘴|嘴型|口型|eyes?|眼睛)$/.test(root.key)) return 0;
                if (/^(zhengchangzui|xiaozui|defaultmouth|normalmouth|headmouth)$/.test(root.key)) return 1;
                return 2;
            };
            options.sort((a,b) => rank(a)-rank(b) || a.root.key.localeCompare(b.root.key,'en',{numeric:true}));
            const initial = kind === 'mouth' || (kind === 'eyes' && (rank(options[0]) === 0 || /^eyes?\d+$/.test(options[0].root.key))) ? options[0] : null;
            options.forEach((option, i) => {
                option.label = option === initial ? '默认' : expressionLabels.get(option.root.key) || '造型 {n}';
                option.number = i + (initial ? 0 : 1);
                for (const index of option.indices) bones[index].expression = option;
            });
            groups.push({kind,label,options,initial});
        }
        return groups;
    }

    function createPlan(importData) {
        const model = importData.model?.['minecraft:geometry']?.[0];
        if (!Array.isArray(model?.bones)) throw new Error('模型 JSON 中没有 minecraft:geometry.bones');
        const geometry = {...model,bones:model.bones.map(bone=>({
            ...bone, cubes:bone.cubes?.map(cube=>({...cube}))
        }))};
        const uvStats = prepareUV(geometry);
        const {bones,keys} = skeleton(geometry);
        const expressions = expressionGroups(bones);
        const selected = new Set();
        function choose(group, choice) {
            for (const option of group.options) {
                for (const index of option.indices) {
                    if (option === choice) selected.add(index);
                    else selected.delete(index);
                }
            }
        }
        function reset() {
            selected.clear();
            for (const bone of bones) if (bone.cubeCount && !bone.optional && !bone.expression) selected.add(bone.index);
            for (const group of expressions) choose(group,group.initial);
        }
        reset();
        const extra = importData.source?.properties?.extra_animation;
        return {importData, geometry, uvStats, bones, keys, selected, expressions, choose, reset,
            extraAnimations: Object.keys(extra || {}),
            textureWidth: Number(geometry.description?.texture_width) || 64,
            textureHeight: Number(geometry.description?.texture_height) || 64};
    }

    function playerBones(plan, scale, groups) {
        const anchors = {
            body: ['body','upperbody','upbody'], head: ['head','allhead'],
            leftItem: ['leftitem','lefthand','lefthandlocator'], rightItem: ['rightitem','righthand','righthandlocator']
        };
        const bones = SharedData.createDefaultBones();
        for (const bone of bones) {
            const index = groups.findIndex(g => g.name === bone.name);
            bone.groups = index < 0 ? [] : [[0,index]];
            const names = anchors[bone.name] || [key(bone.name)];
            const source = names.map(name => plan.keys.get(name)).find(b => b?.source.pivot);
            if (source && (anchors[bone.name] || /^(left|right)(Leg|Arm)$/.test(bone.name))) {
                bone.pivot = transform(flip(source.source.pivot), source.matrix).map(v => v*scale);
            } else if (bone.pivot) bone.pivot = bone.pivot.map(v => v*scale);
        }
        const head = bones.find(b => b.name === 'head');
        const body = bones.find(b => b.name === 'body');
        if (head?.pivot && body) body.pivot = [...head.pivot];
        return bones;
    }

    function cubePoints(bone, cube) {
        const [x,y,z] = cube.origin;
        const [w,h,d] = cube.size;
        const inflate = Number(cube.inflate ?? bone.source.inflate) || 0;
        const matrix = around(bone.matrix, cube);
        return Array.from({length:8}, (_,i) => transform([
            i&1 ? -x+inflate : -x-w-inflate,
            i&2 ? y+h+inflate : y-inflate,
            i&4 ? z+d+inflate : z-inflate
        ],matrix));
    }

    function bounds(points) {
        const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
        for (const p of points) for (let i=0; i<3; i++) {
            min[i] = Math.min(p[i],min[i]);
            max[i] = Math.max(p[i],max[i]);
        }
        return {min,max};
    }

    function positionExpressions(plan, parts) {
        const anchors = plan.bones.filter(b => b.target === 'head' && b.cubeCount && !expressionKind(b));
        if (!anchors.length || !plan.expressions.length) return;
        const anchorFor = root => {
            for (let bone = root.parent; bone; bone = bone.parent) if (anchors.includes(bone)) return bone;
            return anchors[0];
        };
        for (const group of plan.expressions) for (const option of group.options) {
            const head = anchorFor(option.root);
            const headParts = parts.get(head.index);
            if (!headParts?.length) continue;
            const inverse = mat4.invert(mat4.create(),head.matrix);
            const local = p => transform(p,inverse);
            const surfaces = headParts.map(c => bounds(c.points.map(local)));
            const points = option.indices.flatMap(i => parts.get(i)?.flatMap(c=>c.points) || []);
            if (!points.length) continue;
            const {min,max} = bounds(points.map(local));
            const x = (min[0]+max[0])/2, y = (min[1]+max[1])/2;
            const face = surfaces.find(s => x >= s.min[0] && x <= s.max[0] && y >= s.min[1] && y <= s.max[1] && min[2] >= s.min[2] && min[2] < (s.min[2]+s.max[2])/2);
            if (!face) continue;
            const dz = face.min[2] - min[2] - 0.15;
            for (const point of points) for (let i=0; i<3; i++) point[i] += head.matrix[8+i]*dz;
        }
    }

    function buildMesh(plan) {
        const parts = new Map();
        for (const bone of plan.bones) {
            if (!bone.cubeCount) continue;
            parts.set(bone.index,bone.source.cubes.map(cube => ({cube, points:cubePoints(bone,cube)})));
        }
        positionExpressions(plan,parts);
        const mesh = [];
        for (const target of ['body','head','leftArm','rightArm','leftLeg','rightLeg']) {
            for (const bone of plan.bones) {
                if (bone.target !== target || !bone.cubeCount) continue;
                const part = {index:bone.index, target, blockCount:0, faces:[]};
                for (const {cube,points} of parts.get(bone.index)) {
                    const uv = cube.uv;
                    const before = part.faces.length;
                    for (const [name,corners] of Object.entries(faces)) {
                        if (!uv[name]) continue;
                        const vertices = corners.map(i=>points[i]);
                        const [a,b,c] = vertices;
                        const normal = vec3.cross([],vec3.sub([],b,a),vec3.sub([],c,a));
                        if (vec3.length(normal) < 1e-9) continue;
                        vec3.normalize(normal,normal);
                        const uvs = uvCorners(uv[name],plan.textureWidth,plan.textureHeight);
                        part.faces.push({vertices,normal,uvs});
                    }
                    if (part.faces.length > before) part.blockCount++;
                }
                if (part.faces.length) mesh.push(part);
            }
        }
        return mesh;
    }

    function recalculateExportNormal(vertices) {
        const flipped = vertices.map(([x,y,z]) => [-x,y,z]);
        const edge1 = vec3.sub([],flipped[1],flipped[0]);
        const edge2 = vec3.sub([],flipped[2],flipped[0]);
        const normal = vec3.cross([],edge1,edge2);
        vec3.normalize(normal,normal);
        return normal.map(value => -Math.round(value * 1000) / 1000);
    }

    function encodeObj(plan, mesh, selected, scale) {
        const lines = ['# Generated from YSM geometry by Skin Studio','o ysm'];
        const groups = [];
        const positions = new Map(), normals = new Map(), uvs = new Map();
        let faceCount = 0, blockCount = 0;
        function insert(map, type, values, precision) {
            const row = values.map(v=>Number(v.toFixed(precision))).join(' ');
            if (!map.has(row)) {
                map.set(row,map.size+1);
                lines.push(`${type} ${row}`);
            }
            return map.get(row);
        }
        for (const part of mesh) {
            if (!selected.has(part.index)) continue;
            if (groups.at(-1)?.name !== part.target) {
                lines.push(`g ${part.target}`);
                groups.push({name:part.target,faceCount:0});
            }
            groups.at(-1).faceCount += part.faces.length;
            faceCount += part.faces.length;
            blockCount += part.blockCount;
            for (const face of part.faces) {
                const n = insert(normals,'vn',recalculateExportNormal(face.vertices),6);
                const corners = face.vertices.map((point,i) => {
                    const v = insert(positions,'v',point.map(value=>value*scale),6);
                    const t = insert(uvs,'vt',face.uvs[i],8);
                    return `${v}/${t}/${n}`;
                });
                lines.push(`f ${corners.join(' ')}`);
            }
        }
        if (!faceCount) throw new Error('请至少选择一个有模型的组');
        return {text: lines.join('\n'), objects:[{name:'ysm',faceCount,blockCount,groups}],
            bones:playerBones(plan,scale,groups), textureWidth:plan.textureWidth, textureHeight:plan.textureHeight};
    }

    function toObj(model, indices, scale = 1) {
        const plan = createPlan({model});
        return encodeObj(plan,buildMesh(plan),new Set(indices),scale);
    }

    const byId = id => document.getElementById(id);
    const setText = (id,source,params) => StudioI18n.bind(byId(id),source,params);
    const optionLabel = option => StudioI18n.t(option.label,{n:option.number});

    function readTexture(file) {
        return new Promise((resolve,reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('贴图读取失败'));
            reader.onload = () => resolve(reader.result);
            reader.readAsDataURL(file);
        });
    }

    async function readPackage(file) {
        if (!global.JSZip) throw new Error('未加载 JSZip，无法读取 YSM 压缩包');
        const archive = await JSZip.loadAsync(file);
        const paths = new Map();
        archive.forEach((name,entry) => {
            if (!entry.dir) paths.set(name.replace(/\\/g,'/').toLowerCase(),entry);
        });
        const sourcePath = [...paths.keys()].find(name => /(^|\/)ysm\.json$/.test(name));
        const base = sourcePath ? sourcePath.slice(0,-8) : '';
        const source = sourcePath ? JSON.parse(await paths.get(sourcePath).async('text')) :
            {metadata:{name:String(file.name || 'YSM 皮肤').replace(/\.[^.]+$/,'')}};
        const player = source.files?.player;
        function find(ref) {
            const name = String(ref || '').replace(/\\/g,'/').replace(/^\.?\//,'').toLowerCase();
            return paths.get(base+name) || paths.get(name);
        }
        async function readModel(entry) {
            if (!entry) return null;
            const model = JSON.parse(await entry.async('text'));
            return Array.isArray(model['minecraft:geometry']) ? model : null;
        }
        let modelEntry = find(player?.model?.main) || find('models/main.json');
        let model = await readModel(modelEntry);
        if (!model) {
            for (const [name,entry] of paths) {
                if (name === sourcePath || !name.endsWith('.json')) continue;
                try {
                    const candidate = await readModel(entry);
                    if (candidate?.['minecraft:geometry']?.some(geometry => Array.isArray(geometry.bones))) {
                        modelEntry = entry;
                        model = candidate;
                        break;
                    }
                } catch (_) {
                }
            }
        }
        if (!modelEntry || !model) throw new Error('ZIP 中至少需要一个包含 minecraft:geometry 的模型 JSON');
        const candidates = [...paths].filter(([name]) => name.endsWith('.png') && !/(^|\/)(?:normal|specular)(?:[-_.]|\/|$)/.test(name));
        const texture = find(player?.texture?.find(t=>t.uv)?.uv) ||
            candidates.find(([name]) => /(^|\/)(?:main|skin|player|texture)[^\/]*\.png$/.test(name))?.[1] || candidates[0]?.[1];
        if (!texture) throw new Error('ZIP 中没有可用的 PNG 贴图');
        return {source,model,modelName:modelEntry.name,textureName:texture.name,
            textureUrl:'data:image/png;base64,' + await texture.async('base64')};
    }

    async function readSeparateFiles() {
        const source = byId('ysmSourceInput').files[0], model = byId('ysmModelInput').files[0], texture = byId('ysmTextureInput').files[0];
        if (!source || !model || !texture) throw new Error('请分别选择 ysm.json、主模型 JSON 和 PNG 贴图');
        return {source:JSON.parse(await source.text()),model:JSON.parse(await model.text()),modelName:model.name,
            textureName:texture.name,textureUrl:await readTexture(texture)};
    }

    class Importer {
        constructor(manager) {
            this.manager = manager;
            this.modal = byId('ysmImportModal');
            this.version = 0;
            this.plan = null;
            this.preview = null;
            this.rows = new Map();
            this.size = 0;
            this.settings = byId('ysmSettings');
            this.settings.onsubmit = e => {e.preventDefault(); this.updateAtlas();};
            this.settings.oninput = () => this.updateAtlas();
            byId('ysmSettingsToggle').onclick = () => {
                this.settings.hidden = !this.settings.hidden;
                byId('ysmSettingsToggle').setAttribute('aria-expanded', String(!this.settings.hidden));
            };
            byId('ysmResetSettings').onclick = () => {
                for (const [name,value] of Object.entries(YsmOptimizer.defaults)) {
                    const input = this.settings.elements.namedItem(name);
                    if (input.type === 'checkbox') input.checked = value;
                    else input.value = value;
                }
                if (this.plan) this.updateAtlas();
            };
            byId('ysmResetSettings').click();
            for (const button of this.modal.querySelectorAll('[data-size]')) button.onclick = () => {
                this.size = Number(button.dataset.size);
                this.updateAtlas();
            };
            byId('ysmPan').onclick = () => {
                this.preview.panMode = !this.preview.panMode;
                byId('ysmPan').setAttribute('aria-pressed',String(this.preview.panMode));
            };
            for (const tab of this.modal.querySelectorAll('.ysm-tabs button')) tab.onclick = () => this.showTab(tab.dataset.tab);
            byId('ysmBoneSearch').oninput = event => {
                const query = event.target.value.trim().toLowerCase();
                for (const [i,input] of this.rows) input.parentElement.hidden = !this.plan.bones[i].name.toLowerCase().includes(query);
            };
            byId('ysmImport').onclick = () => {
                this.modal.hidden = false;
                if (this.plan) this.preview.resize();
            };
            byId('ysmImportClose').onclick = byId('ysmImportCancel').onclick = () => this.close();
            this.modal.onclick = e => { if (e.target === this.modal) this.close(); };
            this.modal.onkeydown = e => { if (e.key === 'Escape') this.close(); };
            const zip = byId('ysmPackageInput');
            const files = ['ysmSourceInput','ysmModelInput','ysmTextureInput'].map(byId);
            for (const input of [zip,...files]) input.onchange = () => {
                if (input === zip) files.forEach(el => {el.value = '';});
                else zip.value = '';
                this.invalidate();
                for (const field of [zip,...files]) {
                    const filename = field.files[0]?.name;
                    const empty = field === zip ? '尚未选择压缩包' : '未选择文件';
                    StudioI18n.bind(field.parentElement.querySelector('.ysm-file-status'),filename ? () => filename : empty);
                }
                setText('ysmStatus','文件已更换，请重新解析。');
            };
            byId('ysmAnalyze').onclick = () => this.analyze();
            byId('ysmApply').onclick = () => this.apply();
            byId('ysmToggleGroup').onclick = () => {
                const {selected} = this.plan;
                if (selected.has(this.picked)) selected.delete(this.picked);
                else selected.add(this.picked);
                this.refresh();
            };
            byId('ysmResetView').onclick = () => this.preview.fit();
            byId('ysmFaceView').onclick = () => this.preview.fit(true);
            byId('ysmZoomIn').onclick = () => this.preview.zoomBy(1.25);
            byId('ysmZoomOut').onclick = () => this.preview.zoomBy(0.8);
            byId('ysmKeepGeometry').onclick = () => { this.plan.reset(); this.pick(null); };
            byId('ysmKeepBody').onclick = () => this.selectGroups(b => !b.optional);
            byId('ysmSelectAll').onclick = () => this.selectGroups(()=>true);
            byId('ysmClearAll').onclick = () => { this.plan.selected.clear(); this.pick(null); };
        }

        close() {
            this.modal.hidden = true;
            byId('ysmImport').focus();
        }

        showTab(name) {
            byId('ysmControls').dataset.tab = name;
            for (const tab of this.modal.querySelectorAll('.ysm-tabs button')) {
                tab.setAttribute('aria-pressed',String(tab.dataset.tab === name));
            }
            if (name === 'groups') this.focusRow();
        }

        stopOptimization() {
            clearTimeout(this.pending);
            this.worker?.terminate();
            this.worker = null;
        }

        updateAtlas() {
            const visible = this.mesh.filter(p=>this.plan.selected.has(p.index));
            const settings = {};
            for (const name of Object.keys(YsmOptimizer.defaults)) {
                const input = this.settings.elements.namedItem(name);
                settings[name] = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
            }
            for (const input of this.settings.elements) {
                if (['similarity','ignoreEffectPixelPercent','downsizeThreshold','checkFlip','fit'].includes(input.name)) input.disabled = settings.onlyRearrange;
            }
            const key = JSON.stringify([this.size,settings,visible.map(p=>p.index)]);
            if (key === this.atlasKey) return;
            this.atlasKey = key;
            this.stopOptimization();
            for (const button of this.modal.querySelectorAll('[data-size]')) {
                button.setAttribute('aria-pressed',String(Number(button.dataset.size)===this.size));
            }
            const apply = byId('ysmApply'), status = byId('ysmTextureStatus');
            status.classList.remove('is-error');
            if (this.atlas) this.preview.updateTexture(this.mesh,this.image);
            this.atlas = null;
            apply.disabled = true;
            if (!visible.length) {
                StudioI18n.bind(status,'请至少选择一个有模型的组');
                return;
            }
            const {width,height} = this.image;
            const size = `${width}×${height}`;
            if (!this.size || (width <= this.size && height <= this.size)) {
                const message = this.size ? '已在目标尺寸内，无需压缩' : '保留原贴图';
                StudioI18n.bind(status,() => `${size} · ${StudioI18n.t(message)}`);
                apply.disabled = false;
                return;
            }
            const fail = message => {
                this.stopOptimization();
                StudioI18n.bind(status,message);
                status.classList.add('is-error');
                this.atlasKey = null;
            };
            if (!this.settings.checkValidity()) {
                fail('参数超出范围或未填写，请检查标红的输入框。');
                return;
            }
            StudioI18n.bind(status,'正在优化 {size} 贴图…',{size});
            this.pending = setTimeout(()=>{
                try {
                    if (!this.pixels) {
                        const source = document.createElement('canvas');
                        source.width = width;
                        source.height = height;
                        const ctx = source.getContext('2d');
                        ctx.drawImage(this.image,0,0);
                        this.pixels = ctx.getImageData(0,0,width,height);
                    }
                    this.worker = runYsmOptimizer(this.pixels,this.mesh,this.plan.selected,this.size,settings,result=>{
                        if (key !== this.atlasKey) return;
                        this.stopOptimization();
                        const output = document.createElement('canvas');
                        output.width = result.image.width;
                        output.height = result.image.height;
                        output.getContext('2d').putImageData(new ImageData(result.image.data,output.width,output.height),0,0);
                        this.atlas = {mesh:result.mesh,image:output};
                        this.preview.updateTexture(result.mesh,output);
                        const dimensions = `${size} → ${output.width}×${output.height}`;
                        const {faces,groups,reduced} = result;
                        StudioI18n.bind(status,() => `${dimensions} · ${StudioI18n.t('{faces} 面共用 {groups} 块纹理',{faces,groups})}` +
                            (reduced ? ` · ${StudioI18n.t('已进一步缩小，请检查细节')}` : ''));
                        apply.disabled = false;
                    },message => {if (key === this.atlasKey) fail(message);});
                } catch (error) {
                    fail(error.message);
                }
            },100);
        }

        invalidate() {
            this.version++;
            this.stopOptimization();
            this.pixels = this.atlas = this.atlasKey = null;
            this.size = 0;
            byId('ysmTexturePanel').hidden = true;
            byId('ysmBoneSearch').value = '';
            this.plan = null;
            this.mesh = null;
            this.image = null;
            this.rows.clear();
            setText('ysmPicked','');
            this.preview?.clear();
            byId('ysmWorkspace').hidden = true;
            byId('ysmFiles').open = true;
            byId('ysmApply').disabled = true;
            byId('ysmAnalyze').disabled = false;
            byId('ysmBoneList').replaceChildren();
            byId('ysmExpressions').replaceChildren();
        }

        async analyze() {
            this.invalidate();
            const version = this.version;
            byId('ysmAnalyze').disabled = true;
            setText('ysmStatus','正在读取模型与贴图…');
            try {
                const file = byId('ysmPackageInput').files[0];
                const data = file ? await readPackage(file) : await readSeparateFiles();
                if (version !== this.version) return;
                const image = new Image();
                image.src = data.textureUrl;
                await image.decode();
                if (version !== this.version) return;
                this.plan = createPlan(data);
                this.mesh = buildMesh(this.plan);
                if (!this.mesh.length) throw new Error('主模型中没有可显示的方块面');
                this.image = image;
                this.size = Math.max(image.width,image.height) >= 256 ? 128 : 0;
                this.preview ??= new YsmPreview(byId('ysmPreviewCanvas'),index=>this.pick(index));
                byId('ysmFiles').open = false;
                byId('ysmTexturePanel').hidden = false;
                byId('ysmWorkspace').hidden = false;
                await this.preview.load(this.mesh,image,this.plan.selected,this.plan.keys.get('head')?.index);
                this.picked = null;
                this.renderPlan();
                byId('ysmExpressionTab').hidden = !this.plan.expressions.length;
                this.showTab(this.plan.expressions.length ? 'expressions' : 'groups');
                this.pick(null);
                const {boxes,fixed} = this.plan.uvStats;
                setText('ysmStatus','{name} · {texture} · 箱型转逐面 {boxes} 个 · 修复 {fixed} 个 UV 面',{
                    name:data.source.metadata?.name || data.modelName,texture:data.textureName,boxes,fixed
                });
                this.modal.querySelector('.ysm-modal-body').scrollTop = 0;
            } catch (error) {
                if (version !== this.version) return;
                this.invalidate();
                setText('ysmStatus',error.message || 'YSM 文件解析失败');
            } finally {
                if (version === this.version) byId('ysmAnalyze').disabled = false;
            }
        }

        renderPlan() {
            const {bones,expressions,extraAnimations} = this.plan;
            const list = byId('ysmBoneList');
            for (const bone of bones) {
                if (!bone.cubeCount || bone.expression) continue;
                const label = document.createElement('label');
                label.className = 'ysm-bone-row';
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.dataset.boneIndex = bone.index;
                input.onchange = () => {
                    if (input.checked) this.plan.selected.add(bone.index);
                    else this.plan.selected.delete(bone.index);
                    this.pick(bone.index);
                };
                const name = document.createElement('span');
                name.className = 'ysm-bone-name';
                name.textContent = name.title = bone.name;
                const detail = document.createElement('span');
                detail.className = 'ysm-bone-detail';
                StudioI18n.bind(detail,() => StudioI18n.t('{count} 方块',{count:bone.cubeCount}) +
                    (bone.optional ? ` · ${StudioI18n.t('附件')}` : ''));
                label.append(input,name,detail);
                list.append(label);
                this.rows.set(bone.index,input);
            }
            const panel = byId('ysmExpressions');
            panel.hidden = !expressions.length;
            this.choices = [];
            for (const group of expressions) {
                const strip = document.createElement('div');
                strip.className = 'ysm-expression-strip';
                const title = document.createElement('strong');
                StudioI18n.bind(title,group.label);
                panel.append(title,strip);
                for (const option of [...group.options,null]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    const caption = document.createElement('span');
                    StudioI18n.bind(caption,option ? () => optionLabel(option) : (group.initial ? '不移植' : '无'));
                    if (option) button.append(this.preview.thumbnail(option.indices));
                    button.append(caption);
                    button.onclick = () => {
                        this.plan.choose(group,option);
                        this.pick(null);
                    };
                    this.choices.push({button,group,option});
                    strip.append(button);
                }
            }
            this.preview.resize();
            byId('ysmAnimations').hidden = !extraAnimations.length;
            byId('ysmAnimationList').textContent = extraAnimations.join(' · ');
        }

        selectGroups(predicate) {
            for (const bone of this.plan.bones) {
                if (bone.expression || !bone.cubeCount) continue;
                if (predicate(bone)) this.plan.selected.add(bone.index);
                else this.plan.selected.delete(bone.index);
            }
            this.pick(null);
        }

        pick(index) {
            this.picked = index;
            this.refresh();
            this.focusRow();
        }

        focusRow() {
            const row = this.rows.get(this.picked)?.parentElement;
            if (row?.offsetHeight) {
                const list = byId('ysmBoneList');
                list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight-row.offsetHeight)/2;
            }
        }

        refresh() {
            const {selected,bones} = this.plan;
            for (const [index,input] of this.rows) {
                input.checked = selected.has(index);
                input.parentElement.classList.toggle('is-picked', index === this.picked);
            }
            for (const {button,group,option} of this.choices) {
                const active = group.options.find(o=>o.indices.some(i=>selected.has(i))) || null;
                button.setAttribute('aria-pressed',String(option === active));
            }
            const picked = bones[this.picked];
            const keep = selected.has(this.picked);
            const toggle = byId('ysmToggleGroup');
            toggle.hidden = !picked;
            StudioI18n.bind(toggle,keep ? '不移植此组' : '恢复此组');
            setText('ysmPicked',() => {
                const {t} = StudioI18n;
                if (!picked) return t('点选方块，查看并排除它所在的组');
                const group = picked.expression && this.plan.expressions.find(g=>g.options.includes(picked.expression));
                const label = group ? `${t(group.label)} · ${optionLabel(picked.expression)}` : picked.name;
                return `${label} · ${t('{count} 方块',{count:picked.cubeCount})}${keep ? '' : ` · ${t('已排除')}`}`;
            });
            const count = this.mesh.reduce((sum,p)=>sum+(selected.has(p.index) ? p.blockCount : 0),0);
            this.updateAtlas();
            setText('ysmPreviewHint','{groups} 组 · {count} 方块',{groups:selected.size,count});
            this.preview.highlight(this.picked);
        }

        apply() {
            if (!this.plan || byId('ysmApply').disabled) return;
            try {
                const scale = Number(byId('ysmScale').value);
                if (!Number.isFinite(scale) || scale <= 0) throw new Error('模型缩放必须是大于 0 的数字。');
                const output = this.atlas || this;
                const result = encodeObj(this.plan,output.mesh,this.plan.selected,scale);
                const model = ObjModel.parse(result.text);
                const textureUrl = this.atlas ? output.image.toDataURL('image/png') : this.plan.importData.textureUrl;
                const active = this.manager.activeSkin;
                const skin = active && !active.model && !active.imageUrl ? active : this.manager.addSkin();
                skin.name = this.plan.importData.source.metadata?.name;
                skin.defaultName = 'YSM 皮肤';
                skin.modelStr = result.text;
                skin.model = model;
                skin.bones = result.bones;
                skin.image = output.image;
                skin.imageUrl = textureUrl;
                skin.assignBoneInfoToGroups();
                let warning = '';
                try {
                    skin.saveModelToLS();
                    skin.saveBonesToLS();
                    skin.saveImageToLS();
                } catch (error) {
                    if (error.name !== 'QuotaExceededError') throw error;
                    skin.deleteFromLS();
                    warning = '\n' + StudioI18n.t('浏览器本地空间不足，此皮肤仅保留在当前页面，请在刷新前导出。');
                }
                this.manager.skinListUi.setSkinList(this.manager.skins);
                this.manager.setSkin(skin);
                this.close();
                alert(StudioI18n.t('已移植 {blocks} 个方块，合并为 {parts} 个玩家部位。',{
                    blocks:result.objects[0].blockCount,parts:result.objects[0].groups.length
                }) + warning);
            } catch (error) {
                setText('ysmStatus',error.message || 'YSM 转换失败');
            }
        }
    }

    global.YsmImporter = {createPlan,toObj,attach(manager) {
        return global.__ysmImporter ??= new Importer(manager);
    }};
})(window);
