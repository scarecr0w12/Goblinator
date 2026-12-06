function surface(width, height) {
    if (!width || !height || width > 2048 || height > 2048) throw new Error('Unsupported texture dimensions.');
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function decodeTga(bytes) {
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const type = bytes[2];
    const depth = bytes[16] / 8;
    if (bytes[1] || ![2, 10].includes(type) || ![3, 4].includes(depth)) throw new Error('Unsupported TGA encoding.');
    const image = surface(header.getUint16(12, true), header.getUint16(14, true));
    let index = 18 + bytes[0];
    for (let pixel = 0; pixel < image.width * image.height;) {
        const packet = type === 10 ? bytes[index++] : 0;
        const repeat = packet >= 128;
        const count = 1 + (packet & 127);
        for (let i = 0; i < count && pixel < image.width * image.height; i++, pixel++) {
            if (index + depth > bytes.length) throw new Error('Truncated TGA pixels.');
            const x = pixel % image.width;
            const y = Math.floor(pixel / image.width);
            const row = bytes[17] & 32 ? y : image.height - y - 1;
            const col = bytes[17] & 16 ? image.width - x - 1 : x;
            image.data.set([bytes[index + 2], bytes[index + 1], bytes[index], depth === 4 ? bytes[index + 3] : 255],
                (row * image.width + col) * 4);
            if (!repeat) index += depth;
        }
        if (repeat) index += depth;
    }
    return image;
}

function decodeBlp(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'BLP2') throw new Error('Unsupported BLP container.');
    const image = surface(view.getUint32(12, true), view.getUint32(16, true));
    const offset = view.getUint32(20, true);
    const length = view.getUint32(84, true);
    const encoding = bytes[8], depth = bytes[9], alphaType = bytes[10];
    if (!offset || offset + length > bytes.length) throw new Error('Truncated BLP mipmap.');
    if (encoding === 1) {
        const count = image.width * image.height;
        const alphaOffset = offset + count;
        if (![0, 1, 4, 8].includes(depth) || count + Math.ceil(count * depth / 8) > length || offset < 1172) {
            throw new Error('Unsupported BLP palette.');
        }
        for (let i = 0; i < count; i++) {
            const color = 148 + bytes[offset + i] * 4;
            const packed = bytes[alphaOffset + Math.floor(i * depth / 8)];
            const mask = (1 << depth) - 1;
            const alpha = depth ? (packed >> (i * depth % 8) & mask) * 255 / mask : 255;
            image.data.set([bytes[color + 2], bytes[color + 1], bytes[color], alpha], i * 4);
        }
    } else if (encoding === 2) decodeBlocks(image, view, offset, length, depth, alphaType);
    else if (encoding === 3 && length >= image.data.length) {
        for (let i = 0; i < image.data.length; i += 4) {
            image.data.set([bytes[offset + i + 2], bytes[offset + i + 1], bytes[offset + i], bytes[offset + i + 3]], i);
        }
    } else throw new Error('Unsupported BLP encoding.');
    return image;
}

function decodeBlocks(image, view, offset, length, depth, alphaType) {
    const alphaBytes = depth > 1 ? 8 : 0;
    const block = 8 + alphaBytes;
    if (Math.ceil(image.width / 4) * Math.ceil(image.height / 4) * block > length) throw new Error('Truncated BLP blocks.');
    const color565 = value => [(value >> 11) * 255 / 31, (value >> 5 & 63) * 255 / 63, (value & 31) * 255 / 31];
    for (let y = 0; y < image.height; y += 4) {
        for (let x = 0; x < image.width; x += 4, offset += block) {
            const start = offset + alphaBytes;
            const first = view.getUint16(start, true);
            const second = view.getUint16(start + 2, true);
            const a = color565(first), b = color565(second);
            const opaque = alphaBytes || !depth || first > second;
            const colors = [a, b, a.map((value, index) => opaque ? (2 * value + b[index]) / 3 : (value + b[index]) / 2),
                a.map((value, index) => opaque ? (value + 2 * b[index]) / 3 : 0)];
            const colorBits = view.getUint32(start + 4, true);
            let alphas;
            if (alphaBytes && alphaType === 7) {
                const low = view.getUint8(offset), high = view.getUint8(offset + 1);
                alphas = [low, high];
                const divisions = low > high ? 7 : 5;
                for (let i = 1; i < divisions; i++) alphas.push(((divisions - i) * low + i * high) / divisions);
                if (divisions === 5) alphas.push(0, 255);
            }
            for (let i = 0; i < 16; i++) {
                const column = x + i % 4, row = y + (i >> 2);
                if (column >= image.width || row >= image.height) continue;
                const color = colorBits >>> (i * 2) & 3;
                let alpha = !opaque && color === 3 ? 0 : 255;
                if (alphas) {
                    const bit = i * 3, index = offset + 2 + (bit >> 3);
                    const packed = view.getUint8(index) | (index < offset + 7 ? view.getUint8(index + 1) << 8 : 0);
                    alpha = alphas[packed >> (bit & 7) & 7];
                } else if (alphaBytes) alpha = (view.getUint8(offset + (i >> 1)) >> ((i & 1) * 4) & 15) * 17;
                image.data.set([...colors[color], alpha], (row * image.width + column) * 4);
            }
        }
    }
}

function texturePath(addon, texture) {
    if (typeof texture !== 'string') return;
    const pieces = texture.replaceAll('\\', '/').split('/');
    if (pieces[0]?.toLowerCase() !== 'interface' || pieces[1]?.toLowerCase() !== 'addons' ||
        pieces[2]?.toLowerCase() !== addon.toLowerCase()) return;
    const local = pieces.slice(3);
    if (!local.length || local.some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part))) return;
    return local.join('/');
}

module.exports = { decodeBlp, decodeTga, texturePath };
