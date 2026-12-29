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
        const bg = p.bgColor, faceView = p.view;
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
        p.view=faceView;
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
        assert 'highlighted fields' in page.inner_text('#ysmTextureStatus')
        activate('.ysm-modal .studio-language')
        assert '标红' in page.inner_text('#ysmTextureStatus')
        assert page.input_value('#ysmSettings [name="similarity"]') == '101'
        activate('.ysm-modal .studio-language')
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


def check_language(page, mobile):
    activate = page.tap if mobile else page.click
    assert page.get_attribute('html', 'lang') == ('zh-CN' if mobile else 'en')
    activate('.top-bar .studio-language')
    page.reload()
    assert page.get_attribute('html', 'lang') == ('en' if mobile else 'zh-CN')
    if not mobile:
        assert page.title() == 'Minecraft 皮肤工作室'
        assert page.inner_text('#addSkin').strip() == '添加皮肤'
        activate('.top-bar .studio-language')
    assert page.title() == 'Minecraft Skin Studio'
    assert page.get_attribute('#uploadTexture', 'aria-label') == 'Upload texture'
    assert page.locator('.skin-name-text').first.text_content() == 'Skin #0'
    assert not page.evaluate('''() => [...document.querySelectorAll('body *:not(script, style, .studio-language)')]
        .flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data)
            .concat([e.title, e.placeholder, e.getAttribute('aria-label')]))
        .filter(text => /[一-龥]/.test(text))''')
    activate('#ysmImport')
    assert page.get_attribute('#ysmBoneSearch', 'placeholder') == 'Search groups'
    assert page.locator('.ysm-file-action').first.inner_text() == 'Choose file'
    activate('#ysmAnalyze')
    page.wait_for_function('!ysmAnalyze.disabled')
    assert page.inner_text('#ysmStatus').startswith('Select ysm.json')
    activate('.ysm-modal .studio-language')
    assert page.inner_text('#ysmStatus').startswith('请分别选择')
    assert page.inner_text('#ysmApply') == '一键移植'
    assert page.get_attribute('#ysmZoomIn', 'aria-label') == '放大预览'
    activate('.ysm-modal .studio-language')
    activate('#ysmImportClose')


def check_preview_language(page, mobile):
    activate = page.tap if mobile else page.click
    toggle = '.ysm-modal .studio-language'
    snapshot = '''() => {
        const {plan, picked, preview, size} = __ysmImporter;
        return [[...plan.selected], picked, {...preview.view}, size, ysmScale.value,
                [...document.querySelectorAll('.ysm-bone-name')].map(e => e.textContent),
                [...document.querySelectorAll('.ysm-file-card input')].filter(e => e.files.length)
                    .map(e => e.parentElement.querySelector('.ysm-file-status').textContent)];
    }'''
    page.fill('#ysmScale', '1.25')
    before = page.evaluate(snapshot)
    atlas = page.evaluate_handle('__ysmImporter.atlas')
    thumbnail = page.locator('.ysm-expression-strip canvas').first.element_handle()
    assert 'UV faces fixed:' in page.inner_text('#ysmStatus')
    assert 'Mouth' in page.text_content('#ysmExpressions')
    assert 'Excluded' in page.inner_text('#ysmPicked')
    activate(toggle)
    assert '修复' in page.inner_text('#ysmStatus')
    assert '嘴型' in page.text_content('#ysmExpressions')
    assert '已排除' in page.inner_text('#ysmPicked')
    assert page.inner_text('#ysmToggleGroup') == '恢复此组'
    assert page.evaluate('el => el.isConnected', thumbnail)
    assert page.evaluate('atlas => __ysmImporter.atlas === atlas', atlas)
    assert page.evaluate(snapshot) == before
    activate(toggle)
    assert page.evaluate(snapshot) == before
    assert page.inner_text('#ysmToggleGroup') == 'Restore group'
    assert page.is_enabled('#ysmApply')
    page.fill('#ysmScale', '1')


def check_docks(page, mobile):
    if mobile:
        assert page.is_visible('#mobileNavProps') and page.is_hidden('#skinsDock') and page.is_hidden('#propertiesDock')
        page.tap('#mobileNavProps')
        assert page.is_visible('#treePanel') and page.is_hidden('#editorPanel')
    else:
        assert page.is_hidden('.mobile-nav') and page.is_visible('#skinsDock') and page.is_visible('#propertiesDock')
    assert page.evaluate('''() => {
        const c = primaryCanvas.getBoundingClientRect();
        const p = propertiesDock.getBoundingClientRect();
        return c.width > innerWidth * .25 && c.height > innerHeight * .25 &&
            p.right <= innerWidth + 1 && p.bottom <= innerHeight + 1 &&
            (p.top >= c.bottom - 1 || p.left >= c.right - 1);
    }'''), 'The properties panel overlaps the model'
    bone = page.locator('#groupTree .bone-row button').last
    bone.scroll_into_view_if_needed()
    scroll = page.evaluate('groupTree.scrollTop')
    name = bone.text_content()
    if mobile:
        bone.tap()
    else:
        bone.click()
    assert page.inner_text('#selectionName') == name
    assert page.locator('#groupTree input, #groupTree select').count() == 0, 'Duplicate editor in the hierarchy'
    assert page.locator('#inspector input:visible').count() == 6
    assert page.locator('#inspector select').is_visible()
    if mobile:
        assert page.is_hidden('#treePanel')
        assert page.evaluate('editorPanel.scrollHeight <= editorPanel.clientHeight + 1'), 'Parent selector clipped'
        page.tap('.dock-switch [data-view="tree"]')
        assert page.is_visible('#treePanel') and page.is_hidden('#editorPanel')
        assert page.evaluate('groupTree.scrollTop') == scroll
        page.tap('#groupTree .selected button')
        page.tap('#mobileNavSkins')
        assert page.is_hidden('#propertiesDock') and page.is_visible('#export')
        page.tap('#skinsDock .dock-toggle')
        assert page.is_hidden('#skinsDock') and page.is_hidden('#propertiesDock')
        page.tap('#mobileNavProps')
        assert page.is_visible('#editorPanel') and page.inner_text('#selectionName') == name
    else:
        assert page.is_visible('#treePanel')
        assert page.evaluate('''() => {
            const row = groupTree.querySelector('.selected').getBoundingClientRect();
            const list = groupTree.getBoundingClientRect();
            return row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
        }'''), 'Selected bone scrolled out of view when opening properties'
        width = page.evaluate('primaryCanvas.clientWidth')
        for dock in ('#skinsDock', '#propertiesDock'):
            page.click(dock + ' .dock-toggle')
            assert page.locator(dock + ' > :not(.dock-header):visible').count() == 0
            assert page.evaluate('primaryCanvas.clientWidth') > width
            page.click(dock + ' .dock-toggle')
            assert page.evaluate('primaryCanvas.clientWidth') == width
        assert page.inner_text('#selectionName') == name


def check_navigation(page):
    links = page.locator('.tool-nav a')
    assert links.all_text_contents() == ['Merge', 'Skin Studio', 'Packer', 'UV Fix']
    assert page.locator('.tool-nav [aria-current="page"]').text_content() == 'Skin Studio'
    root = Path(__file__).resolve().parents[1]
    assert links.evaluate_all('items => items.map(item => item.href)') == [
        (root / 'index.html').as_uri(), STUDIO + '#studio',
        (root / 'littleskinpacker/index.html').as_uri(), (root / 'uvfixer/index.html').as_uri()]
    assert page.locator('.mobile-nav button').all_text_contents() == ['Skins', 'Model', 'Properties']
    viewport = page.viewport_size
    for lang in ['en', 'zh-CN']:
        assert page.get_attribute('html', 'lang') == lang
        for width, height in [(320, 568), (390, 844), (568, 320), (768, 1024), (961, 600), (1141, 800), (1261, 800), (1280, 800)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('document.fonts.ready')
            assert page.evaluate('''() => {
                const controls = document.querySelectorAll('.top-bar, .toolbar-actions, .tool-nav, .tool-nav a, .top-bar button, .mobile-nav button');
                return [...controls].filter(el => el.clientWidth).every(el =>
                    el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1 &&
                    getComputedStyle(el).fontFamily.includes('Fusion Pixel'));
            }'''), (lang, width, height)
        page.set_viewport_size(viewport)
        page.tap('.top-bar .studio-language')
    for panel in ['skins', 'properties', 'canvas']:
        page.tap(f'.mobile-nav [data-panel="{panel}"]')
        assert page.locator('.mobile-nav [aria-pressed="true"]').get_attribute('data-panel') == panel
        assert page.evaluate('''() => {
            const current = getComputedStyle(document.querySelector('.tool-nav [aria-current]'));
            return [...document.querySelectorAll('.mobile-nav .active, #skins .selected, .dock-switch [aria-pressed="true"]')]
                .filter(el => el.clientWidth).every(el => {
                    const style = getComputedStyle(el);
                    return style.backgroundColor === current.backgroundColor && style.border === current.border && style.boxShadow === current.boxShadow;
                });
        }'''), panel


def check_mobile_editor(browser):
    page = browser.new_page(offline=True, is_mobile=True, has_touch=True, locale='en-US',
                            viewport={'width': 390, 'height': 844})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(STUDIO)
    check_navigation(page)
    page.tap('#mobileNavProps')
    assert page.is_visible('.tree-empty') and page.is_disabled('#addBoneFromGeo')
    for action, file in [('uploadModel', 'steve.obj'), ('uploadTexture', 'steve.png')]:
        with page.expect_file_chooser() as chooser:
            page.tap('#' + action)
        chooser.value.set_files(Path(__file__).resolve().parents[1] / 'skinstudio' / file)
    page.wait_for_function('uiManager.activeSkin.model && uiManager.activeSkin.image')
    assert page.locator('#skins .selected .skin-flag.active').count() == 2
    page.tap('#groupTree .group-row button')
    assert page.is_hidden('#deleteBone') and page.is_hidden('#treePanel')
    page.select_option('#inspector select', 'head')
    assert page.input_value('#inspector select') == 'head'
    page.tap('.dock-switch [data-view="tree"]')
    page.tap('.bone-row button[title="head"]')
    page.get_by_role('spinbutton', name='Pivot X').fill('-7.5')
    rotation = page.get_by_role('spinbutton', name='Rotation Z')
    rotation.fill('17')
    rotation.blur()
    page.select_option('#inspector select', 'waist')
    for width, height in [(320, 568), (568, 320), (844, 390), (768, 1024), (390, 844)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.wait_for_function('primaryCanvas.width === primaryCanvas.offsetWidth && primaryCanvas.height === primaryCanvas.offsetHeight')
        assert page.evaluate('''() => {
            const c = primaryCanvas.getBoundingClientRect();
            const p = propertiesDock.getBoundingClientRect();
            return (c.bottom <= p.top || c.right <= p.left) && c.height > innerHeight / 4 &&
                c.width > innerWidth / 4 && editorPanel.scrollHeight <= editorPanel.clientHeight + 1 &&
                ![...document.querySelectorAll('.top-bar, .toolbar-actions, .content-area, #editorPanel, .mobile-nav')]
                    .some(el => el.scrollWidth > el.clientWidth + 1);
        }'''), (width, height)
        assert page.input_value('#inspector select') == 'waist'
    page.wait_for_function('!uiManager.activeSkin.savePropertiesRequested')
    session = page.context.new_cdp_session(page)
    def drag(selector, dx, dy):
        box = page.locator(selector).bounding_box()
        x, y = box['x'] + box['width'] * .65, box['y'] + 15
        session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        for i in range(1, 7):
            session.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x+dx*i/6, 'y': y+dy*i/6}]})
        session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

    drag('#propertiesDock .dock-header', 0, 80)
    assert page.is_hidden('#propertiesDock')
    page.tap('#mobileNavProps')
    assert page.is_visible('#editorPanel')
    before = page.evaluate('uiManager.primaryCanvas.renderer.rotationX')
    drag('#primaryCanvas', 66, 12)
    assert page.evaluate('uiManager.primaryCanvas.renderer.rotationX') != before
    page.tap('#mobileNavSkins')
    assert page.is_visible('#skinsDock')
    session.detach()
    for _ in range(4):
        page.tap('#addSkin')
    assert page.evaluate('''() => skins.querySelector('.selected').getBoundingClientRect().bottom <= skins.getBoundingClientRect().bottom''')
    page.tap('#mobileNavProps')
    assert page.is_visible('.tree-empty') and page.is_hidden('#editorPanel')
    page.reload()
    page.wait_for_function('uiManager.activeSkin.image')
    page.tap('#mobileNavProps')
    page.tap('.bone-row button[title="head"]')
    assert page.get_by_role('spinbutton', name='Pivot X').input_value() == '-7.5'
    assert page.get_by_role('spinbutton', name='Rotation Z').input_value() == '17'
    assert page.input_value('#inspector select') == 'waist'
    assert not errors, errors
    page.close()


def exercise(browser, packages, mobile=False):
    page = browser.new_page(offline=True,has_touch=mobile,is_mobile=mobile,locale='zh-CN' if mobile else 'en-US',
                            viewport={'width':390,'height':844} if mobile else {'width':1366,'height':850})
    page.set_default_timeout(6000)
    errors, messages = [], []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('dialog',lambda d: (messages.append(d.message), d.accept()))
    page.goto(STUDIO)
    check_language(page, mobile)
    expected = []
    for i,package in enumerate(packages):
        page.click('#ysmImport')
        texture = choose_files(page,package,separate=mobile or i%2==1)
        assert page.evaluate('ysmImportModal.scrollWidth<=ysmImportModal.clientWidth')
        check_expressions(page)
        check_camera(page,mobile)
        check_preview_language(page, mobile)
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
            page.tap('.ysm-modal .studio-language')
            page.tap('#ysmApply')
        else:
            page.click('#ysmApply')
        assert page.is_hidden('#ysmImportModal'), page.inner_text('#ysmStatus')
        assert messages[-1].startswith('已移植' if mobile else 'Conversion complete.')
        assert page.evaluate('uiManager.activeSkin.model.objects.length===1 && uiManager.primaryCanvas.renderer.hasTexture')
        assert page.evaluate('''() => {
            const name = __ysmImporter.plan.importData.source.metadata?.name;
            return !name || document.querySelector('.skin.selected .skin-name-text').textContent === name;
        }''')
    if not mobile:
        check_export(page,expected)
    check_docks(page, mobile)
    if not mobile:
        assert 'Pivot' in page.inner_text('#inspector')
        parent = page.locator('#inspector select').first
        value = parent.input_value()
        page.click('.top-bar .studio-language')
        assert '枢纽点' in page.inner_text('#inspector')
        assert parent.input_value() == value
        check_export(page,expected)
        page.reload()
        assert page.get_attribute('html', 'lang') == 'zh-CN'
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
            check_mobile_editor(browser)
            exercise(browser,args.packages)
            exercise(browser,args.packages[:1],mobile=True)
            print('Offline sidebar editing, import, gestures, picking, expression visibility, export and reload passed.')
        finally:
            browser.close()
