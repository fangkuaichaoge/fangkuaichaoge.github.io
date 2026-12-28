import argparse
import json
from pathlib import Path
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


STUDIO = (Path(__file__).resolve().parents[1] / 'skinstudio' / 'index.html').as_uri()


def choose_files(page, package, separate):
    with ZipFile(package) as src:
        entries = [name for name in src.namelist() if not name.endswith('/')]
        source_name = next((name for name in entries if name.lower().endswith('ysm.json')), None)
        def archive_path(reference):
            reference = str(reference).replace('\\\\','/').lstrip('./').lower()
            return next((name for name in entries if name.lower().endswith(reference)), reference)
        if source_name:
            source = json.loads(src.read(source_name))
            player = source['files']['player']
            model_name = archive_path(player['model']['main'])
            texture_ref = player['texture'][0].get('uv') if isinstance(player['texture'][0], dict) else player['texture'][0]
            texture = archive_path(texture_ref)
        else:
            model_name = None
            for name in entries:
                if not name.lower().endswith('.json'):
                    continue
                try:
                    candidate = json.loads(src.read(name))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    continue
                geometries = candidate.get('minecraft:geometry', [])
                if any(isinstance(geometry, dict) and isinstance(geometry.get('bones'), list) for geometry in geometries):
                    model_name = name
                    break
            pngs = [name for name in entries if name.lower().endswith('.png') and not any(token in name.lower() for token in ('normal', 'specular'))]
            texture = next((name for name in pngs if Path(name).stem.lower() in ('main', 'skin', 'player', 'texture')), None) or (pngs[0] if pngs else None)
            assert model_name and texture, 'model-only ZIP fixture has no model JSON or PNG'
        if separate and not source_name:
            separate = False
        if separate:
            for field, name in [('Source', source_name), ('Model', model_name), ('Texture', texture)]:
                page.set_input_files(f'#ysm{field}Input', {
                    'name': Path(name).name,
                    'mimeType': 'image/png' if field == 'Texture' else 'application/json',
                    'buffer': src.read(name),
                })
        else:
            page.set_input_files('#ysmPackageInput', package)
        assert page.is_disabled('#ysmApply')
        page.click('#ysmAnalyze')
        page.wait_for_function('!ysmAnalyze.disabled')
        page.wait_for_function('!ysmApply.disabled')
        assert page.is_enabled('#ysmApply'), page.inner_text('#ysmStatus')
        assert page.evaluate('''() => {
            const importer=__ysmImporter;
            return Math.max(importer.image.width,importer.image.height)<256 || importer.size===128;
        }''')
        assert page.evaluate('''() => {
            const reference=__ysmImporter.preview.referenceRanges;
            const min=Math.min(...reference.map(range=>range.min[1]));
            const max=Math.max(...reference.map(range=>range.max[1]));
            return reference.length===13 && reference.filter(range=>range.anchor).length===1 && max-min===32.75;
        }''')
        return src.read(texture)


def check_expressions(page):
    page.click('#ysmFaceView')
    report = page.evaluate('''() => {
        const {plan,preview:p} = __ysmImporter;
        const gl = p.context;
        const mouths = plan.expressions.find(g=>g.kind==='mouth');
        const initial = mouths.options.filter(o=>o.indices.some(i=>plan.selected.has(i)));
        const thumbs = Array.from(document.querySelectorAll('.ysm-expression-strip:first-of-type canvas'), c => c.toDataURL());
        const bg = p.bgColor;
        const pixels = new Uint8Array(p.canvas.width*p.canvas.height*4);
        const missing = [];
        for (const group of plan.expressions) {
            for (const option of group.options) {
                plan.choose(group,option);
                const focus = p.modelRanges.filter(r=>option.indices.includes(r.index));
                if (focus.length) p.view = p.frame(focus);
                p.picking = true;
                p.bgColor = [0,0,0,1];
                p.draw();
                gl.readPixels(0,0,p.canvas.width,p.canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
                let visible = false;
                for(let i=0; i<pixels.length; i+=4) {
                    if (option.indices.includes(pixels[i]+pixels[i+1]*256-1)) { visible=true; break; }
                }
                if (!visible) missing.push(option.root.name);
            }
            plan.choose(group,group.initial);
        }
        p.picking=false;
        p.bgColor=bg;
        p.draw();
        gl.readPixels(0,0,p.canvas.width,p.canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return {texture:p.hasTexture, error:gl.getError(),colors:new Set(new Uint32Array(pixels.buffer)).size,
            initial:initial.map(o=>o.root.name), plain:plan.bones.some(b=>b.key==='mouth' && b.cubeCount),
            missing, thumbs:new Set(thumbs).size};
    }''')
    print(report, flush=True)
    assert report['texture'] and not report['error'] and report['colors'] > 10
    assert len(report['initial']) == 1 and report['thumbs'] > 1
    if report['plain']:
        assert report['initial'][0].lower() == 'mouth'
    assert not report['missing']
    page.locator('.ysm-expression-strip').first.locator('button').nth(1).click()
    assert page.evaluate('''() => {
        const {plan}=__ysmImporter;
        const group=plan.expressions.find(g=>g.kind==='mouth');
        return group.options.every((o,i)=>o.indices.every(n=>plan.selected.has(n)===(i===1)));
    }''')


def check_camera(page, mobile):
    canvas = page.locator('#ysmPreviewCanvas')
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    x, y = box['x']+box['width']/2, box['y']+box['height']/2
    if mobile:
        session = page.context.new_cdp_session(page)
        for kind, points in [('touchStart', [(x-30,y),(x+30,y)]), ('touchMove',[(x-50,y+14),(x+50,y+14)]), ('touchEnd',[])]:
            session.send('Input.dispatchTouchEvent', {'type': kind,'touchPoints':[{'x':a,'y':b,'id':i} for i,(a,b) in enumerate(points)]})
        page.wait_for_function('__ysmImporter.preview.view.zoom>1 && __ysmImporter.preview.view.y!==0')
        session.detach()
    else:
        page.mouse.move(x,y)
        page.mouse.wheel(0,-100)
        page.wait_for_function('__ysmImporter.preview.view.zoom>1')
        for button in ['right','left']:
            page.mouse.move(x,y)
            page.mouse.down(button=button)
            page.mouse.move(x+45,y+10,steps=3)
            page.mouse.up(button=button)
        assert page.evaluate('__ysmImporter.preview.view.x > 0.05 && __ysmImporter.preview.view.yaw > 0.2')
    assert page.evaluate('__ysmImporter.picked===null && ysmScale.value==="1"')
    page.click('#ysmResetView')
    assert page.evaluate('__ysmImporter.preview.view.zoom===1 && !__ysmImporter.preview.view.yaw')
    page.click('#ysmFaceView')
    if mobile:
        canvas.tap()
    else:
        canvas.click()
    assert page.is_visible('#ysmToggleGroup')
    activate = page.tap if mobile else page.click
    activate('#ysmToggleGroup')
    assert page.evaluate('!__ysmImporter.plan.selected.has(__ysmImporter.picked)')
    activate('#ysmToggleGroup')
    assert page.evaluate('__ysmImporter.plan.selected.has(__ysmImporter.picked)')
    activate('#ysmToggleGroup')
    activate('#ysmImportClose')
    activate('#ysmImport')
    page.wait_for_function('!ysmApply.disabled')
    assert page.evaluate('!__ysmImporter.plan.selected.has(__ysmImporter.picked) && !ysmApply.disabled')


def check_atlas(page, mobile, index):
    activate = page.tap if mobile else page.click
    if mobile:
        assert 'YSM' in page.inner_text('#ysmImport')
        activate('#ysmGroupTab')
        page.fill('#ysmBoneSearch','head')
        assert page.locator('.ysm-bone-row:visible').count() > 0
        assert all('head' in text.lower() for text in page.locator('.ysm-bone-row:visible').all_inner_texts())
        page.fill('#ysmBoneSearch','')
        activate('#ysmExpressionTab')
    if index == 0:
        activate('[data-size="64"]')
        activate('#ysmSettingsToggle')
        page.fill('#ysmSettings [name="similarity"]','101')
        assert page.is_disabled('#ysmApply')
        activate('#ysmResetSettings')
        activate('#ysmSettingsToggle')
    for size in (128,64):
        activate(f'[data-size="{size}"]')
        page.wait_for_function('!ysmApply.disabled')
        assert page.evaluate('''size=>{
            const {atlas,plan,preview}=__ysmImporter;
            return atlas.image.width===size && atlas.image.height===size && !preview.context.getError() &&
                atlas.mesh.filter(p=>plan.selected.has(p.index)).every(p=>p.faces.every(f=>f.uvs.flat().every(v=>v>=0&&v<=1)));
        }''',size)
    activate('#ysmToggleGroup')
    page.wait_for_function('!ysmApply.disabled')
    assert page.evaluate('__ysmImporter.plan.selected.has(__ysmImporter.picked) && !!__ysmImporter.atlas')
    activate('#ysmToggleGroup')
    target = [0,128,64][index%3] if not mobile else 128
    activate(f'[data-size="{target}"]')
    page.wait_for_function('!ysmApply.disabled')
    assert page.evaluate('size=>size ? __ysmImporter.atlas.image.width===size : !__ysmImporter.atlas',target)
    return target


def check_export(page, expected):
    with page.expect_download() as download:
        page.click('#export')
    with ZipFile(download.value.path()) as pack:
        assert pack.testzip() is None
        geometry = json.loads(pack.read('geometry.json'))
        assert len(json.loads(pack.read('skins.json'))['skins']) == len(expected)
        for i, (texture, counts) in enumerate(expected):
            assert pack.read(f'skin_{i}.png') == texture
            entry = geometry[f'geometry.n{i}']
            assert entry['texturewidth'] == int.from_bytes(texture[16:20],'big')
            assert entry['textureheight'] == int.from_bytes(texture[20:24],'big')
            bones = entry['bones']
            assert {b['name']:len(b['poly_mesh']['polys']) for b in bones if 'poly_mesh' in b} == counts
            for bone in bones:
                if 'poly_mesh' not in bone:
                    continue
                mesh = bone['poly_mesh']
                sizes = [len(mesh[k]) for k in ['positions','normals','uvs']]
                for face in mesh['polys']:
                    assert len(face) == 4
                    assert all(0 <= k < size for v in face for k,size in zip(v,sizes))


def exercise(browser, packages, mobile=False):
    page = browser.new_page(offline=True,has_touch=mobile,is_mobile=mobile,
                            viewport={'width':390,'height':844} if mobile else {'width':1366,'height':850})
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog',lambda d:d.accept())
    page.goto(STUDIO)
    expected = []
    for i,package in enumerate(packages):
        page.click('#ysmImport')
        texture = choose_files(page,package,separate=mobile or i%2==1)
        assert page.evaluate('ysmImportModal.scrollWidth<=ysmImportModal.clientWidth')
        check_expressions(page)
        check_camera(page,mobile)
        target = check_atlas(page,mobile,i)
        if target:
            import base64
            texture = base64.b64decode(page.evaluate("__ysmImporter.atlas.image.toDataURL().split(',')[1]"))
        counts = page.evaluate('''() => {
            const {plan,mesh}=__ysmImporter, counts={};
            for(const p of mesh) if(plan.selected.has(p.index)) counts[p.target]=(counts[p.target]||0)+p.faces.length;
            return counts;
        }''')
        expected.append((texture,counts))
        if mobile:
            page.tap('#ysmApply')
        else:
            page.click('#ysmApply')
        assert page.is_hidden('#ysmImportModal'), page.inner_text('#ysmStatus')
        assert page.evaluate('uiManager.activeSkin.model.objects.length===1 && uiManager.primaryCanvas.renderer.hasTexture')
    if not mobile:
        check_export(page,expected)
        page.reload()
        page.wait_for_function('uiManager.skins.every(s=>s.model && s.image)')
        check_export(page,expected)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('packages',type=Path,nargs='+')
    parser.add_argument('--channel',default='msedge')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.channel,headless=True,
            args=['--disable-background-networking','--enable-unsafe-swiftshader'])
        try:
            exercise(browser,args.packages)
            exercise(browser,args.packages[:1],mobile=True)
            print('Offline import, gestures, picking, expression visibility, export and reload passed.')
        finally:
            browser.close()
