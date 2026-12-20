import struct
def dbf(p):
    d = open(p, 'rb').read(); n, hl, rl = struct.unpack('<xxxxIHH', d[:12]); f = []; o = 32
    while d[o] != 13:
        f.append((d[o:o+11].split(b'\0')[0].decode(), d[o+16])); o += 32
    rows = []
    for i in range(n):
        r = d[hl+i*rl+1:hl+(i+1)*rl]; c = 0; row = {}
        for k, l in f: row[k] = r[c:c+l].decode('utf-8', 'ignore').strip(); c += l
        rows.append(row)
    return rows
def shp(p):
    d = open(p, 'rb').read(); o = 100; out = []
    while o < len(d):
        ln = struct.unpack('>4xI', d[o:o+8])[0]*2; b = d[o+8:o+8+ln]; o += 8+ln
        t = struct.unpack('<i', b[:4])[0]
        if t == 0: out.append([]); continue
        np_, npt = struct.unpack('<ii', b[36:44]); parts = struct.unpack('<%di' % np_, b[44:44+4*np_]) + (npt,)
        q = 44+4*np_; pts = struct.unpack('<%dd' % (2*npt), b[q:q+16*npt])
        out.append([[(pts[2*i], pts[2*i+1]) for i in range(parts[k], parts[k+1])] for k in range(np_)])
    return out
