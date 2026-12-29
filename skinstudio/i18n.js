const StudioI18n = (() => {
    const en = {
        'Minecraft 皮肤工作室': 'Minecraft Skin Studio',
        '方块工具箱': 'Block Tools', '皮肤工具': 'Skin tools', '编辑区域': 'Editor panels',
        '合并工具': 'Merge', '皮肤工作室': 'Skin Studio', '皮肤打包': 'Packer', 'UV 修复': 'UV Fix',
        '上传模型': 'Upload model', '上传纹理': 'Upload texture',
        '皮肤列表': 'Skins', '皮肤': 'Skins', '模型': 'Model', '纹理': 'Texture',
        '皮肤 #{index}': 'Skin #{index}', 'YSM 皮肤': 'YSM skin',
        '添加皮肤': 'Add skin', '删除皮肤': 'Delete skin', '导出包': 'Export pack',
        '属性': 'Properties', '几何层级': 'Hierarchy',
        '展开或收起皮肤列表': 'Toggle skins panel', '展开或收起属性栏': 'Toggle properties panel',
        '选择骨骼或组以编辑属性': 'Select a bone or group to edit its properties.',
        '创建骨骼': 'Add bone', '自动分组': 'Auto-group', '枢纽点映射': 'Map pivots', '删除骨骼': 'Delete bone',
        '该组未关联骨骼': 'No bone assigned to this group.', '无 (根骨骼)': 'None (root bone)',
        '枢纽点': 'Pivot', '旋转': 'Rotation', '父骨骼': 'Parent', '骨骼': 'Bone',
        '请先选择或创建一个皮肤！': 'Select or create a skin first.',
        '请输入骨骼名称：': 'Enter a bone name:',
        '已存在名为“{name}”的骨骼！': 'A bone named “{name}” already exists.',
        '是否要设置父骨骼？\n\n当前骨骼列表:\n{bones}\n\n点击确定设置父骨骼，点击取消创建根骨骼': 'Assign a parent bone?\n\nAvailable bones:\n{bones}\n\nChoose OK to assign a parent or Cancel to create a root bone.',
        '请输入父骨骼名称（区分大小写）:': 'Enter the parent bone name (case-sensitive):',
        '未找到名为“{name}”的骨骼！将创建为根骨骼': 'Bone “{name}” not found. A root bone will be created instead.',
        '骨骼“{name}”添加成功！': 'Added bone “{name}”.', '父骨骼：{name}': 'Parent: {name}',
        '请先在几何层级中选择一个骨骼！': 'Select a bone in the hierarchy first.',
        '请选择一个骨骼（而不是组）！': 'Select a bone, not a group.',
        '确定要删除骨骼“{name}”吗？\n\n注意：删除骨骼会同时删除其关联的所有组！': 'Delete bone “{name}”?\n\nThis also deletes all groups assigned to it.',
        '请先上传一个 OBJ 模型！': 'Upload an OBJ model first.',
        '自动分组完成！\n\n成功匹配: {count} 个物体': 'Auto-grouping complete.\n\nObjects matched: {count}',
        '已自动分配到 body: {count} 个物体\n\n自动分配的物体:': 'Objects assigned to body: {count}\n\nAssigned objects:',
        '请上传一个 JSON 模型源文件！': 'Upload a JSON model file.',
        '枢纽点映射\n\n请确认源文件缩放与 SkinStudio 内的模型比例\n输入缩放比例（如 0.8），不缩放请输入 1 或留空：': 'Map pivots\n\nEnter the scale factor from the source model to the Skin Studio model (e.g. 0.8). Enter 1 or leave blank for no scaling:',
        '输入的缩放比例无效，将使用默认值 1': 'Invalid scale. Using 1 instead.',
        'JSON 文件解析失败！请确保文件格式正确。\n\n错误：{error}': 'Could not parse the JSON file. Check its format.\n\nError: {error}',
        '枢纽点映射完成！\n\n成功应用: {count} 个骨骼': 'Pivot mapping complete.\n\nBones updated: {count}',
        '没有可导出的皮肤！': 'There are no skins to export.',
        '导出失败：{error}': 'Export failed: {error}', '无法创建 zip 写入器：{error}': 'Could not create the ZIP writer: {error}',

        '导入 YSM 源文件、模型和贴图': 'Import YSM source files, models and textures',
        '快捷移植': 'Quick Import', 'YSM 快捷移植': 'YSM Quick Import', '关闭': 'Close',
        '把 YSM 几何模型转换为可编辑的 Bedrock 皮肤模型': 'Convert YSM geometry into an editable Bedrock skin model.',
        '选择或更换 YSM 文件': 'Choose or change YSM files',
        'YSM 压缩包（推荐）': 'YSM ZIP (recommended)',
        '自动读取 ysm.json（可选）、模型 JSON 和主贴图': 'Automatically finds the model JSON, main texture and optional ysm.json.',
        '选择文件': 'Choose file', '未选择文件': 'No file selected',
        '尚未选择压缩包': 'No ZIP selected', '或分别选择': 'Or select individual files',
        'ysm.json 源文件': 'Source (ysm.json)', '用于读取名称和动作/表情清单': 'Provides the name, animations and expressions.',
        '主模型 JSON': 'Main model (JSON)', '通常是 models/main.json': 'Usually models/main.json',
        '主贴图 PNG': 'Main texture (PNG)', '与模型 UV 对应的原始贴图': 'Original texture matching the model UVs.',
        '先选择一个 YSM 压缩包（可只含模型 JSON 和 PNG），或分别选择 ysm.json、主模型 JSON 和 PNG。': 'Choose a YSM ZIP (a model JSON and PNG are enough), or select ysm.json, the model JSON and PNG separately.',
        '是否压缩贴图？': 'Compress texture?', '贴图尺寸上限': 'Maximum texture size', '不压缩': 'Original', '参数': 'Settings',
        '像素相似度 %': 'Pixel similarity %', '缩小相似度 %': 'Scale similarity %', '忽略有效像素低于 %': 'Ignore coverage below %',
        '面间隙 px': 'Gap (px)', '内边距 px': 'Padding (px)', '复用翻转纹理': 'Reuse flipped textures',
        '固定方形尺寸': 'Fixed square size', '仅重排，不合并或缩小': 'Repack only (no merging or scaling)',
        '装不下时进一步缩小': 'Shrink to fit', '恢复默认参数': 'Reset settings',
        '仅处理选中组的逐面 UV。相似度越高，越少合并或缩小。允许进一步缩小时可能损失细节，请先检查预览。算法改编自 MCNeteaseDevs / UV-Optimizer。': 'Only per-face UVs in selected groups are processed. Higher similarity means less merging and downscaling. Shrinking to fit may reduce detail, so check the preview. Adapted from MCNeteaseDevs / UV-Optimizer.',
        '缩小预览': 'Zoom out', '放大预览': 'Zoom in', '切换拖动方式': 'Toggle pan mode',
        '平移': 'Pan', '看脸': 'Face', '全身': 'Full body', 'YSM 模型预览': 'YSM model preview',
        '右侧 Steve：32 格高度参考 · 橙点为 body/head 共用枢纽点': 'Steve (right): 32 units tall · Orange dot: shared body/head pivot',
        '不移植此组': 'Exclude group', '恢复此组': 'Restore group',
        '拖动旋转 · 滚轮缩放 · 右键或 Shift 拖动平移 · 双指缩放和平移': 'Drag to rotate · Scroll to zoom · Right-drag or Shift-drag to pan · Pinch to zoom and pan',
        '轻点选组 · 单指旋转或平移 · 双指缩放和移动': 'Tap to pick · Drag to rotate or pan · Pinch to zoom and pan',
        '表情': 'Expressions', '分组': 'Groups', '移植分组': 'Groups to import', '搜索分组名称': 'Search groups',
        '恢复默认': 'Reset', '仅主体': 'Body only', '含附件': 'Include extras', '清空': 'Clear',
        '源文件动作列表': 'Source animations', '只移植当前静态表情，不播放 YSM 动画。': 'Only the current expression is imported. YSM animations are not played.',
        '缩放倍率': 'Scale', '取消': 'Cancel', '解析文件': 'Load files', '一键移植': 'Convert',

        '嘴型': 'Mouth', '眼神': 'Eyes', '面部表情': 'Face effects', '眉形': 'Brows',
        '猫嘴': 'Cat mouth', '虎牙': 'Fangs', '小嘴': 'Small mouth', '常态': 'Neutral', '闭眼': 'Closed',
        '睁大眼': 'Wide open', '哭泣': 'Crying', '泪眼': 'Teary', '失神': 'Blank', '脸红': 'Blush',
        '脸部阴影': 'Shadow', '眯眼': 'Squint', '默认': 'Default', '造型 {n}': 'Style {n}', '不移植': 'Skip', '无': 'None',
        '文件已更换，请重新解析。': 'Files changed. Load them again to update the preview.',
        '正在读取模型与贴图…': 'Loading model and texture…',
        '{name} · {texture} · 箱型转逐面 {boxes} 个 · 修复 {fixed} 个 UV 面': '{name} · {texture} · Box UVs converted: {boxes} · UV faces fixed: {fixed}',
        '{count} 方块': 'Cubes: {count}', '附件': 'Extra', '已排除': 'Excluded',
        '点选方块，查看并排除它所在的组': 'Pick a cube to inspect or exclude its group.',
        '{groups} 组 · {count} 方块': 'Groups: {groups} · Cubes: {count}',
        '已在目标尺寸内，无需压缩': 'Already within the size limit', '保留原贴图': 'Keeping original texture',
        '正在优化 {size} 贴图…': 'Optimizing {size} texture…',
        '{faces} 面共用 {groups} 块纹理': 'Faces: {faces} · Texture tiles: {groups}',
        '已进一步缩小，请检查细节': 'Downscaled to fit. Check the details.',
        '模型骨骼存在循环父子关系': 'The bone hierarchy contains a cycle.',
        '模型 JSON 中没有 minecraft:geometry.bones': 'The model JSON is missing minecraft:geometry.bones.',
        '请至少选择一个有模型的组': 'Select at least one group with geometry.',
        '贴图读取失败': 'Could not read the texture.', '未加载 JSZip，无法读取 YSM 压缩包': 'JSZip is unavailable. Cannot read the YSM ZIP.',
        'ZIP 中至少需要一个包含 minecraft:geometry 的模型 JSON': 'Include a model JSON with minecraft:geometry in the ZIP.',
        'ZIP 中没有可用的 PNG 贴图': 'The ZIP contains no usable PNG texture.',
        '请分别选择 ysm.json、主模型 JSON 和 PNG 贴图': 'Select ysm.json, the main model JSON and a PNG texture.',
        '主模型中没有可显示的方块面': 'The main model has no visible cube faces.',
        '无法初始化 WebGL 模型预览': 'Could not initialize the WebGL model preview.',
        '参数超出范围或未填写，请检查标红的输入框。': 'Check the highlighted fields for missing or out-of-range values.',
        '请选择 64 或 128 的贴图上限': 'Choose a texture size limit of 64 or 128.',
        '逐面 UV 采样范围过大，请检查模型尺寸或减少分组。': 'The per-face UV sample area is too large. Check the model dimensions or select fewer groups.',
        '压缩线程启动失败，请切回不压缩或重试。': 'Could not start compression. Retry or select Original.',
        '模型缩放必须是大于 0 的数字。': 'Scale must be a number greater than 0.',
        'YSM 文件解析失败': 'Could not read the YSM files.', 'YSM 转换失败': 'YSM conversion failed.',
        '浏览器本地空间不足，此皮肤仅保留在当前页面，请在刷新前导出。': 'Browser storage is full. This skin is only available on this page. Export it before refreshing.',
        '已移植 {blocks} 个方块，合并为 {parts} 个玩家部位。': 'Conversion complete. Cubes: {blocks} · Player parts: {parts}.'
    };
    for (const size of ['64×64', '128×128']) {
        en[`当前参数无法装入 ${size}。请减少间隙或内边距、允许进一步缩小，或改用更大尺寸。`] = `Cannot fit the texture into ${size}. Reduce the gap or padding, enable Shrink to fit, or choose a larger size.`;
    }

    const storageKey = 'skinstudio.language';
    let language = /^en\b/i.test(navigator.language) ? 'en' : 'zh-CN';
    try {
        const saved = localStorage.getItem(storageKey);
        if (saved === 'en' || saved === 'zh-CN') language = saved;
    } catch (error) {
        console.warn(error);
    }

    function t(source, params) {
        const message = language === 'en' && Object.hasOwn(en, source) ? en[source] : source;
        return params ? message.replace(/\{(\w+)\}/g, (_, key) => params[key]) : message;
    }

    const bindings = new WeakMap();
    function register(element, render) {
        element.dataset.i18n = '';
        bindings.set(element, render);
        render();
    }

    function bind(element, source, params) {
        register(element, () => {
            element.textContent = typeof source === 'function' ? source() : t(source, params);
        });
    }

    // Capture only the original UI, before any file names or model data enter the DOM.
    function markup(root) {
        for (const element of root.querySelectorAll('*')) {
            if (element.matches('script, style')) continue;
            const updates = [];
            for (const node of element.childNodes) {
                if (node.nodeType !== Node.TEXT_NODE) continue;
                const original = node.data, source = original.trim();
                if (Object.hasOwn(en, source)) updates.push(() => { node.data = original.replace(source, () => t(source)); });
            }
            for (const attr of ['title', 'placeholder', 'aria-label']) {
                const source = element.getAttribute(attr);
                if (source && Object.hasOwn(en, source)) updates.push(() => element.setAttribute(attr, t(source)));
            }
            if (updates.length) register(element, () => updates.forEach(update => update()));
        }
    }

    function updateLanguage() {
        document.documentElement.lang = language;
        document.title = t('Minecraft 皮肤工作室');
        for (const button of document.querySelectorAll('.studio-language')) {
            button.textContent = language === 'en' ? '中文' : 'English';
            button.lang = language === 'en' ? 'zh-CN' : 'en';
            button.title = language === 'en' ? '切换到简体中文' : 'Switch to English';
        }
    }

    updateLanguage();
    markup(document.body);
    for (const button of document.querySelectorAll('.studio-language')) {
        button.onclick = () => {
            language = language === 'en' ? 'zh-CN' : 'en';
            try {
                localStorage.setItem(storageKey, language);
            } catch (error) {
                console.warn(error);
            }
            updateLanguage();
            for (const element of document.querySelectorAll('[data-i18n]')) bindings.get(element)();
        };
    }
    return { t, bind, markup };
})();
