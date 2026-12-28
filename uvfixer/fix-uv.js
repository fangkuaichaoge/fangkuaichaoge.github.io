const UVFixer = {
    fixUV(face) {
        if (!face || typeof face !== 'object') return false;
        let size = face.uv_size;
        if (size === undefined || size === null) size = [0, 0];
        if (!Array.isArray(size) || size.length < 2) return false;
        const width = Math.max(1, Math.abs(size[0]));
        const height = Math.max(1, Math.abs(size[1]));
        if (width === size[0] && height === size[1]) return false;
        face.uv_size = [width, height];
        return true;
    }
};
