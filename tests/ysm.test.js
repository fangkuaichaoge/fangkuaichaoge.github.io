const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const studio = path.join(__dirname, '../skinstudio');
const read = name => fs.readFileSync(path.join(studio, name), 'utf8');
const context = vm.createContext({ console });
vm.runInContext('this.window = this', context);
for (const [, code] of read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    if (/gl-matrix - High performance|^\s*class (ObjModel|SharedData|UiHelper)\b|^\s*let mat4 =/.test(code))
        vm.runInContext(code, context);
}
vm.runInContext(read('../uvfixer/fix-uv.js'), context);
vm.runInContext(read('ysm-uv-optimizer.js'), context);
const optimizer = vm.runInContext('YsmOptimizer', context);
vm.runInContext(read('ysm-importer.js'), context);
const { ObjModel, Skin, YsmImporter, vec3, UVFixer } = vm.runInContext('({ObjModel, Skin, YsmImporter, vec3, UVFixer})', context);
const cube = { origin: [0, 0, 0], size: [2, 3, 4], uv: [0, 0] };
const source = bones => ({ 'minecraft:geometry': [{ description: { texture_width: 16, texture_height: 32 }, bones }] });
function convert(bones, selected = bones.map((_, i) => i)) {
    const result = YsmImporter.toObj(source(bones), new Set(selected), 1);
    const model = ObjModel.parse(result.text);
    return { result, model };
}

function checkFaces(m) {
    for (const f of m.indices) {
        assert.equal(f.length, 4);
        const [a,b,c,d] = f.map(i => m.vertexData[i[0]]);
        const ab = vec3.sub([], b, a), ac = vec3.sub([], c, a), ad = vec3.sub([], d, a);
        const normal = vec3.cross([], ab, ac);
        assert.ok(vec3.dot(normal, vec3.cross([], ac, ad)) > 0, 'folded or collapsed quad');
        vec3.normalize(normal, normal);
        const exportNormal = [-normal[0], normal[1], normal[2]];
        for (const [, n, uv] of f) {
            assert.ok(vec3.dot(exportNormal, m.normalData[n]) > 0.999, 'normal must follow the exported face');
            assert.ok(m.uvData[uv].every(Number.isFinite));
        }
    }
}

test('all six faces split into two consistently wound triangles sharing eight positions', () => {
    const { model } = convert([{ name: 'Head', cubes: [cube] }]);
    assert.equal(model.indices.length, 6);
    checkFaces(model);
    assert.equal(model.vertexData.length, 8);
    assert.equal(model.createVertexArray().length, 36 * 3);
    assert.equal(model.createUVArray().length, 36 * 2);
    const front = model.indices.find(f => f.every(i => model.vertexData[i[0]][2] === 0));
    for (const [i,,t] of front) {
        const [x,y] = model.vertexData[i];
        assert.deepEqual([...model.uvData[t]], [(4-x)/16, 1-(7-y)/32]);
    }
});

test('convert box UV to six faces, repair per-face sizes and keep source unchanged', () => {
    const model = source([{name:'Head', mirror:true, cubes:[cube,
        {...cube,uv:{north:{uv:[5,7],uv_size:[-2,0]},east:{uv:[2,3]}}}]}]);
    const plan = YsmImporter.createPlan({model});
    const [box,custom] = plan.geometry.bones[0].cubes;
    assert.equal(plan.uvStats.boxes,1);
    assert.equal(plan.uvStats.fixed,8);
    assert.equal(Object.keys(box.uv).length,6);
    assert.ok(Object.values(box.uv).every(f=>f.uv_size.every(v=>v>=1)));
    assert.ok(box.uv.down.flipV && box.uv.down.flipU);
    assert.deepEqual([...custom.uv.north.uv],[3,7]);
    assert.deepEqual([...custom.uv.north.uv_size],[2,1]);
    assert.deepEqual([...custom.uv.east.uv_size],[1,1]);
    assert.equal(custom.uv.south,undefined);
    assert.ok(Array.isArray(cube.uv));
    assert.equal(model['minecraft:geometry'][0].bones[0].cubes[1].uv.north.uv_size[0],-2);
});

test('shared UV fixer preserves missing face sizes as one pixel', () => {
    const face = {};
    assert.equal(UVFixer.fixUV(face), true);
    assert.deepEqual([...face.uv_size], [1,1]);
});

function atlasFace(x,y,w,h,side) {
    return {uvs:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(([u,v])=>[u/side,1-v/side])};
}

function pixelAt(image,face,u,v) {
    const [a,b,,d] = face.uvs;
    const [x,y] = a.map((n,i)=>n+(b[i]-n)*u+(d[i]-n)*v);
    const offset = (Math.floor((1-y)*image.height)*image.width+Math.floor(x*image.width))*4;
    return Array.from(image.data.slice(offset,offset+4));
}

test('reuse flipped patterns and remap signed and rotated corners without changing their pixels', () => {
    const image = {width:16,height:16,data:new Uint8ClampedArray(16*16*4)};
    for (let y=0;y<2;y++) for (let x=0;x<4;x++) image.data.set([x<2?x*100:(3-x)*100,y*100,0,255],4*(16*y+x));
    const faces = [atlasFace(0,0,2,2,16),atlasFace(2,0,2,2,16),atlasFace(4,2,-2,-2,16)];
    faces[1].uvs.push(faces[1].uvs.shift());
    const mesh = [{index:0,faces},{index:1,faces:[atlasFace(0,0,8,8,16)]}];
    const result = optimizer.optimize(image,mesh,new Set([0]),64,{similarity:100,downsizeThreshold:100,padding:1,gap:1});
    assert.equal(result.groups,1);
    assert.equal(result.faces,3);
    assert.equal(result.mesh[1],mesh[1]);
    faces.forEach((face,i)=>{
        for (const u of [0.25,0.75]) for (const v of [0.25,0.75]) {
            assert.deepEqual(pixelAt(result.image,result.mesh[0].faces[i],u,v),pixelAt(image,face,u,v));
        }
    });
    const separate = optimizer.optimize(image,mesh,new Set([0]),64,{checkFlip:false});
    assert.equal(separate.groups,2);
    const unchanged = optimizer.optimize(image,mesh,new Set([0]),64,{onlyRearrange:true});
    assert.equal(unchanged.groups,3);
});

test('overfull atlas respects the requested bound or fails without dropping faces', () => {
    const data = new Uint8ClampedArray(128*128*4);
    for(let i=0;i<128*128;i++) data.set([i%128*2,Math.floor(i/128)*2,20,255],i*4);
    const image = {width:128,height:128,data};
    const mesh = [{index:0,faces:[atlasFace(0,0,128,128,128)]}];
    const selected = new Set([0]);
    const result = optimizer.optimize(image,mesh,selected,64);
    assert.equal(result.image.width,64);
    assert.equal(result.image.height,64);
    assert.equal(result.reduced,true);
    assert.equal(result.faces,1);
    assert.throws(()=>optimizer.optimize(image,mesh,selected,64,{fit:false}),/64×64/);
    assert.throws(()=>optimizer.optimize(image,mesh,selected,64,{onlyRearrange:true}),/64×64/);
    assert.equal(mesh[0].faces[0].uvs[1][0],1);
});

test('flat single-sided planes keep negative UV sizes and omitted faces stay absent', () => {
    const plane = { origin: [0,0,0], size: [2,3,0], uv: {north: {uv: [4,7], uv_size: [-2,-3]}} };
    const {model} = convert([{name:'Head',cubes:[plane]}]);
    assert.equal(model.indices.length, 1);
    checkFaces(model);
    for (const [i,,t] of model.indices[0]) {
        const [x,y] = model.vertexData[i];
        assert.deepEqual([...model.uvData[t]], [(4+x)/16,1-(4+y)/32]);
    }
});

test('bake parent and cube transforms even if only a child is selected', () => {
    const {model} = convert([
        {name:'Hair',parent:'Head',cubes:[{...cube,pivot:[0,0,0],rotation:[90,0,0]}]},
        {name:'Head',pivot:[1,0,0],rotation:[0,0,90]}
    ], [0]);
    checkFaces(model);
    assert.ok(model.vertexData.some(p => vec3.distance(p, [-5, -1, -3]) < 1e-5));
});

test('one OBJ, a group per player part, no neck in head or filtered geometry', () => {
    const rows = [['AllHead'], ['MHead','AllHead'], ['BoZi','AllHead'], ['Head','MHead'], ['Hair','Head'], ['LeftArm'], ['LeftForeArm','LeftArm'], ['LeftHand','LeftForeArm'], ['RightArm'], ['LeftLeg'], ['RightLeg'], ['mouth2','Head']];
    const bones = rows.map(([name,parent],i) => ({name,parent,pivot:[i,1,0],cubes:[{...cube,origin:[i*3,0,0]}]}));
    const {model,result} = convert(bones, rows.slice(0,-1).map((_,i)=>i));
    assert.equal(model.objects.length,1);
    assert.equal(model.objects[0].groups.length,6);
    const skin = new Skin(0);
    Object.assign(skin,{model,bones:result.bones,image:{width:16,height:32}});
    skin.assignBoneInfoToGroups();
    const exported = skin.exportGeometry();
    const byName = new Map(exported.bones.map(b=>[b.name,b]));
    for (const [name, count] of Object.entries({body:3,head:2,leftArm:3,rightArm:1,leftLeg:1,rightLeg:1}))
        assert.equal(byName.get(name).poly_mesh.polys.length, count*6, name);
    assert.deepEqual([...byName.get('head').pivot],[3,1,0]);
     assert.deepEqual([...byName.get('body').pivot],[3,1,0]);
    assert.deepEqual([...byName.get('leftItem').pivot],[7,1,0]);
    assert.ok(!byName.has('MHead'));
    assert.equal(model.indices.length,66);
});

test('skirts stay with the body while real legs stay independent below downbody', () => {
    const rows = [
        ['Body'], ['DownBody', 'Body'], ['LeftLeg', 'DownBody'], ['RightLeg', 'DownBody'],
        ['Leg', 'DownBody'], ['Skirt', 'DownBody'], ['SkirtTrim', 'Skirt'], ['DressBottom', 'RightLeg']
    ];
    const model = source(rows.map(([name, parent]) => ({name, parent, cubes:[cube]})));
    const plan = YsmImporter.createPlan({model});
    const target = name => plan.bones.find(b => b.name === name).target;
    assert.equal(target('LeftLeg'), 'leftLeg');
    assert.equal(target('RightLeg'), 'rightLeg');
    assert.equal(target('Leg'), 'leftLeg');
    assert.equal(target('DownBody'), 'body');
    assert.equal(target('Skirt'), 'body');
    assert.equal(target('SkirtTrim'), 'body');
    assert.equal(target('DressBottom'), 'body');
    const result = YsmImporter.toObj(model, rows.map((_, i) => i));
    assert.deepEqual([...result.objects[0].groups.map(group => group.name)], ['body', 'leftLeg', 'rightLeg']);
});

test('choose one mouth with its details, independently of eyes and excluded parts', () => {
    const rows = [['Head'],['mouth2','Head'],['teeth','mouth2'],['Mouth','Head'],['mouth1','Head'],['Eyes','Head'],['pupil','Eyes'],['biyan','Head'],['cap','Head']];
    const plan = YsmImporter.createPlan({model:source(rows.map(([name,parent])=>({name,parent,cubes:[cube]})))});
    const selected = () => [...plan.selected].sort((a,b)=>a-b);
    assert.deepEqual(selected(),[0,3,5,6,8]);
    plan.selected.delete(8);
    const mouths = plan.expressions.find(group=>group.kind==='mouth');
    plan.choose(mouths, mouths.options.find(option=>option.indices.includes(1)));
    assert.deepEqual(selected(),[0,1,2,5,6]);
    const eyes = plan.expressions.find(group=>group.kind==='eyes');
    plan.choose(eyes, eyes.options.find(option=>option.indices.includes(7)));
    assert.deepEqual(selected(),[0,1,2,7]);
    plan.choose(mouths, null);
    assert.deepEqual(selected(),[0,7]);
});

test('recognize lettered and nested eye-shape options', () => {
    const rows = [
        ['Head'], ['eyesX','Head'], ['eyesA','eyesX'], ['eye_B2','eyesX'], ['eyelid','Head']
    ];
    const plan = YsmImporter.createPlan({model:source(rows.map(([name,parent],i)=>({name,parent,cubes:i===1?[]:[cube]})))});
    const eyes = plan.expressions.find(group=>group.kind==='eyes');
    assert.deepEqual([...eyes.options.map(option=>option.root.name)], ['eye_B2','eyesA']);
});

test('an effect inside a mouth container stays independent, accessories inherit visibility', () => {
    const rows = [['Head'],['Facemouth','Head'],['emoji','Facemouth'],['mouth','Facemouth'],['mouth2','Facemouth'],['spectacles','Head'],['glow','spectacles']];
    const plan = YsmImporter.createPlan({model:source(rows.map(([name,parent],i)=>({name,parent,cubes:i===1?[]:[cube]})))});
    assert.deepEqual([...plan.selected],[0,3]);
    const [mouth,effect] = plan.expressions;
    assert.equal(mouth.options.length,2);
    plan.choose(effect,effect.options[0]);
    plan.choose(mouth,mouth.options[1]);
    assert.deepEqual([...plan.selected],[0,2,4]);
});

test('hand pivots follow parent rotation and scale; nested geometry stays with its limb', () => {
    const bones = [
        {name:'LeftArm',rotation:[0,0,90]},
        {name:'LeftHandLocator',parent:'LeftArm',pivot:[1,1,1]},
        {name:'LeftHand',parent:'LeftArm',pivot:[2,0,0]},
        {name:'cuff',parent:'LeftHand',cubes:[cube]},
        {name:'RightLeg'}, {name:'shoe',parent:'RightLeg',cubes:[cube]},
        {name:'RightItem',pivot:[5,1,2]}, {name:'RightHand',pivot:[3,1,2]}
    ];
    const result = YsmImporter.toObj(source(bones),[3,5],2);
    const byName = name => result.bones.find(b=>b.name===name);
    assert.ok(vec3.distance(byName('leftItem').pivot,[0,-4,0]) < 1e-5);
    assert.deepEqual([...byName('rightItem').pivot],[-10,2,4]);
    assert.ok(!byName('leftItem').groups.length);
    assert.deepEqual(Array.from(result.objects[0].groups,g=>g.name),['leftArm','rightLeg']);
});

test('a buried expression moves clearly in front of the head in the static mesh', () => {
    const {model} = convert([{name:'Head',cubes:[cube]}, {name:'mouth',parent:'Head',cubes:[{origin:[0.5,1,0.2],size:[1,0.2,0.01],uv:[0,0]}]}]);
    assert.ok(model.vertexData.some(p=>p[2]<-0.14 && p[2]>-0.16));
});

test('UV rotation keeps the four distinct corners in cyclic order and inflate leaves UVs alone', () => {
    const uv = {north:{uv:[1,2],uv_size:[2,3],uv_rotation:90}};
    const {model} = convert([{name:'Head',cubes:[{...cube,uv}]}]);
    const [a,b,c,d] = model.indices[0].map(i=>model.uvData[i[2]]);
    assert.equal(a[0]+c[0],b[0]+d[0]);
    assert.equal(a[1]+c[1],b[1]+d[1]);
    assert.deepEqual(convert([{name:'Head',cubes:[{...cube,inflate:0.6}]}]).model.uvData,convert([{name:'Head',cubes:[cube]}]).model.uvData);
});
