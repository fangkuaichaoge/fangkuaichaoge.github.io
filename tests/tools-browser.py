import argparse
import json
from base64 import b64decode
from io import BytesIO
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


CAPE = ('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAATklEQVR4nO3PUQkAIBTAwNfJOMaysCH8OITBAtxmnf11wwUN'
        'aEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjx2Abp7CIhaoiiZAAAAAElFTkSuQmCC')
ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = [(320, 568), (360, 740), (390, 844), (412, 915), (667, 375), (768, 1024),
             (844, 390), (851, 680), (1024, 768), (1280, 800), (1440, 900)]


def check_layout(page):
    overflow = page.evaluate('''() => [...document.querySelectorAll('body, main, nav, .sheet, button, .pack-item, .cart-item, .skin-card, .result')]
        .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map(el => [el.className || el.tagName, el.scrollWidth, el.clientWidth])''')
    assert not overflow, (page.url, page.viewport_size, overflow)
    fonts = page.evaluate('''() => [...document.querySelectorAll('body, h1, nav a, button, input, select, textarea, .step, .count, code, .skin-meta')]
        .filter(el => el.getClientRects().length && !getComputedStyle(el).fontFamily.startsWith('"Fusion Pixel 12px Proportional SC"'))
        .map(el => [el.tagName, el.className, getComputedStyle(el).fontFamily])''')
    assert not fonts, (page.url, fonts)


def check_loaded_layout(page):
    viewport = page.viewport_size
    for width, height in VIEWPORTS:
        page.set_viewport_size(dict(width=width, height=height))
        check_layout(page)
    page.set_viewport_size(viewport)


def layouts(page, output):
    destinations = ['index.html', 'skinstudio/index.html', 'littleskinpacker/index.html', 'uvfixer/index.html']
    links = page.locator('.tool-nav a').evaluate_all('items => items.map(item => item.href)')
    assert links == [(ROOT / path).as_uri() for path in destinations]
    assert page.locator('.tool-nav [aria-current="page"]').evaluate('el => el.href') == page.url
    assert page.evaluate('''async () => (await document.fonts.load('16px "Fusion Pixel 12px Proportional SC"', '皮肤 UV 123')).length > 0''')
    for width, height in VIEWPORTS:
        page.set_viewport_size(dict(width=width, height=height))
        page.evaluate('document.fonts.ready')
        check_layout(page)
        if page.locator('.preset-pill').count():
            presets = page.locator('.preset-pills').bounding_box()
            if width in (320, 360, 390, 412, 667, 844, 1280):
                assert presets['y'] + presets['height'] <= height, (width, presets)
            if width in (360, 390, 412):
                button = page.locator('#mergeBtn').bounding_box()
                assert button['y'] + button['height'] <= height, button
        if width == 390 and page.locator('.search-bar').count():
            assert page.locator('.search-bar').bounding_box()['height'] + page.locator('.connection').bounding_box()['height'] <= 110
        if width in (390, 1280) and output:
            title = page.locator('h1').inner_text()
            page.screenshot(path=output / f'{title}-{width}.png', full_page=True)


def pack(name):
    stream = BytesIO()
    with ZipFile(stream, 'w') as zip_file:
        geo = 'geometry.' + name
        zip_file.writestr('models/manifest.json', json.dumps({'format_version': 1, 'header': {'name': name}, 'modules': [{}]}))
        zip_file.writestr('models/geometry.json', json.dumps({geo: {'bones': []}}))
        skins = [{'localization_name': name + str(i), 'texture': name + '.png', 'geometry': geo, 'type': 'free'} for i in range(2)]
        zip_file.writestr('models/skins.json', json.dumps({'skins': skins, 'serialize_name': name, 'localization_name': name}))
        zip_file.writestr('models/' + name + '.png', (ROOT / 'skinstudio/steve.png').read_bytes())
    return {'name': name + '.zip', 'mimeType': 'application/zip', 'buffer': stream.getvalue()}


def merge(page):
    assert page.is_disabled('#mergeBtn') and not page.is_visible('#downloadBtn')
    with page.expect_file_chooser() as chooser:
        page.focus('#uploadZone')
        page.keyboard.press('Enter')
    chooser.value.set_files([pack('first'), pack('second')])
    page.wait_for_function('!mergeBtn.disabled')
    page.locator('button[title="下移"]').first.click()
    assert page.locator('.pack-name').first.inner_text() == 'second.zip'
    page.locator('.expand').first.click()
    page.locator('.skin-checkbox').first.check()
    assert page.locator('.btn-toggle-multi').first.is_enabled()
    page.locator('.btn-invert-selection').first.click()
    assert not page.locator('.skin-checkbox').first.is_checked()
    page.locator('[data-preset="2"]').click()
    page.locator('.advanced summary').click()
    assert page.is_checked('#outputMcpack') and page.is_checked('#replaceUuid')
    page.locator('#enableEncryption').check()
    assert page.is_visible('#manifestEditor')
    page.locator('#enableEncryption').uncheck()
    page.locator('.log-fold summary').click()
    check_loaded_layout(page)
    page.click('#mergeBtn')
    page.wait_for_function('!mergeBtn.disabled')
    assert page.is_visible('#downloadBtn'), page.inner_text('#log')
    with page.expect_download() as result:
        page.click('#downloadBtn')
    assert result.value.suggested_filename.endswith('.mcpack')
    with ZipFile(result.value.path()) as z:
        skins = json.loads(z.read('skins.json'))['skins']
        assert len(skins) == 4 and skins[0]['localization_name'].startswith('second')
    page.locator('.pack-actions .delete').first.click()
    assert not page.is_visible('#downloadBtn')
    bad = {'name': 'bad' * 30 + '.zip', 'mimeType': 'application/zip', 'buffer': b'bad'}
    page.set_input_files('#fileInput', bad)
    page.wait_for_selector('.pack-item.error')
    assert page.is_disabled('#mergeBtn')
    check_layout(page)


def littleskin(route):
    url = urlsplit(route.request.url)
    if url.hostname != 'littleskin.cn':
        return route.abort()
    if url.path == '/skinlib/list':
        query = parse_qs(url.query)
        if query['keyword'] == ['error']:
            return route.fulfill(status=503)
        cape = query['filter'] == ['cape']
        offset = 100 if cape else 10 * int(query['page'][0])
        data = [{'tid': offset + i, 'type': 'cape' if cape else 'alex', 'name': f'测试素材 {i}'} for i in range(8)]
        if query['keyword'] == ['empty']:
            data.clear()
        if data:
            data[0]['name'] = '<b>素材</b>' + 'verylongname' * 3
        return route.fulfill(json={'data': data, 'next_page_url': 'next' if offset == 10 and data else None})
    if url.path == '/raw/100':
        return route.fulfill(content_type='image/png', body=b64decode(CAPE))
    if url.path.startswith(('/raw/', '/preview/')):
        return route.fulfill(content_type='image/png', body=(ROOT / 'skinstudio/steve.png').read_bytes())
    return route.abort()


def packer(page):
    page.wait_for_selector('#proxyStatus.success')
    assert not page.is_visible('#proxySelect') and not page.is_visible('#topPagination')
    page.click('.connection summary')
    page.click('#testProxyBtn')
    page.wait_for_selector('#proxyStatus.success')
    check_layout(page)
    page.click('.connection summary')
    page.fill('#keyword', '测试')
    page.press('#keyword', 'Enter')
    page.wait_for_selector('.skin-card')
    assert not page.locator('.skin-name b').count()
    page.click('#nextPageBottom')
    page.wait_for_selector('[data-tid="20"]')
    page.click('#prevPage')
    page.wait_for_selector('[data-tid="10"]')
    page.click('[data-tid="10"]')
    page.click('[data-tid="11"]')
    assert page.inner_text('#selectedTotal') == '2'
    if page.is_visible('.end-jump'):
        page.tap('.end-jump')
        assert page.locator('#library').bounding_box()['y'] < page.viewport_size['height']
        page.tap('.library .jump')
    page.locator('#cartList button[title="下移"]').first.click()
    assert page.locator('#cartList .cart-item-name').first.inner_text() == '测试素材 1'
    page.select_option('#searchType', 'cape')
    assert '披风' in page.inner_text('#resultsTitleText') and not page.is_visible('#topPagination')
    page.click('#searchBtn')
    page.click('[data-tid="100"]')
    page.locator('.cape-select').first.select_option('100')
    page.check('#hideArmor_11')
    check_loaded_layout(page)
    page.fill('#packName', '测试包')
    with page.expect_download() as result:
        page.click('#downloadBtn')
    assert result.value.suggested_filename == '测试包.mcpack'
    with ZipFile(result.value.path()) as z:
        skins = json.loads(z.read('skins.json'))['skins']
        assert len(skins) == 2 and skins[0]['hide_armor']
        assert skins[0]['cape'] == 'cape_100.png' and 'cape_100.png' in z.namelist()
    page.click('#clearCapeCart')
    assert not page.locator('.btn-skin-action.remove').count() and page.locator('.cape-select').first.input_value() == ''
    page.click('#clearCart')
    assert page.is_disabled('#downloadBtn') and page.inner_text('#selectedTotal') == '0'
    for query, expected in [('empty', '未找到'), ('error', '搜索失败')]:
        page.fill('#keyword', query)
        page.press('#keyword', 'Enter')
        page.wait_for_selector('.empty-state strong')
        assert expected in page.inner_text('#results') and page.inner_text('#resultsCount') == '0'
        check_layout(page)


def uv(page):
    assert page.is_disabled('#processBtn') and not page.is_visible('#downloadBtn')
    cube = {'uv': {'north': {'uv_size': [-4, 0]}, 'south': {}, 'up': {'uv_size': [3, 2]}}}
    model = {'minecraft:geometry': [{'bones': [{'cubes': [cube]}]}]}
    file = {'name': 'test.geo.json', 'mimeType': 'application/json', 'buffer': json.dumps(model).encode()}
    page.set_input_files('#fileInput', file)
    assert not page.is_visible('#downloadBtn')
    page.click('#processBtn')
    page.wait_for_selector('#resultBox.success')
    assert '2 个' in page.inner_text('#resultBox')
    with page.expect_download() as result:
        page.click('#downloadBtn')
    assert result.value.suggested_filename == 'test.geo_fixed.json'
    fixed = json.loads(result.value.path().read_bytes())['minecraft:geometry'][0]['bones'][0]['cubes'][0]['uv']
    assert fixed['north']['uv_size'] == [4, 1] and fixed['south']['uv_size'] == [1, 1] and fixed['up']['uv_size'] == [3, 2]
    for invalid in [b'{', b'{}']:
        page.set_input_files('#fileInput', dict(file, name='long' * 25 + '.json', buffer=invalid))
        assert not page.is_visible('#downloadBtn')
        page.click('#processBtn')
        page.wait_for_selector('#resultBox.error')
        assert not page.is_visible('#downloadBtn')
        check_loaded_layout(page)
    page.evaluate('''() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['invalid'], 'wrong.zip'));
        document.querySelector('#uploadArea').dispatchEvent(new DragEvent('drop', {dataTransfer}));
    }''')
    assert page.is_disabled('#processBtn') and not page.is_visible('#downloadBtn')


def run(browser, output):
    for path, exercise in [('index.html', merge), ('littleskinpacker/index.html', packer), ('uvfixer/index.html', uv)]:
        for mobile in [False, True]:
            page = browser.new_page(is_mobile=mobile, has_touch=mobile)
            page.set_default_timeout(5000)
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/*', lambda route: route.continue_() if route.request.url.startswith('file:') else littleskin(route))
            page.goto((ROOT / path).as_uri())
            if not mobile:
                layouts(page, output)
            page.set_viewport_size(dict(width=390, height=844) if mobile else dict(width=1280, height=800))
            exercise(page)
            assert not errors, errors
            page.close()
            print(path, 'mobile' if mobile else 'desktop', 'OK')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--channel', default='msedge')
    parser.add_argument('--screenshots', type=Path)
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel=args.channel, headless=True)
        try:
            run(browser, args.screenshots)
        finally:
            browser.close()
