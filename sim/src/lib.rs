use wasm_bindgen::prelude::*;

const SEA: u16 = u16::MAX;

/// Province id raster plus adjacency graph. Province polygons come in as one flat
/// i32 stream: [n, then per province: nrings, then per ring: npts, x0, y0, x1, y1, ...].
#[wasm_bindgen]
pub struct World {
    w: usize,
    h: usize,
    n: usize,
    ids: Vec<u16>,
    adj_start: Vec<u32>,
    adj: Vec<u16>,
}

#[wasm_bindgen]
impl World {
    #[wasm_bindgen(constructor)]
    pub fn new(w: usize, h: usize, data: &[i32]) -> World {
        let n = data[0] as usize;
        let mut ids = vec![SEA; w * h];
        let mut p = 1usize;
        let mut edges: Vec<(i32, i32, i32, i32)> = Vec::new();
        let mut xs: Vec<f64> = Vec::new();
        for id in 0..n {
            edges.clear();
            let nr = data[p] as usize;
            p += 1;
            let (mut y_min, mut y_max) = (i32::MAX, i32::MIN);
            for _ in 0..nr {
                let np = data[p] as usize;
                p += 1;
                let ring = &data[p..p + np * 2];
                p += np * 2;
                for k in 0..np {
                    let (x0, y0) = (ring[2 * k], ring[2 * k + 1]);
                    let j = (k + 1) % np;
                    let (x1, y1) = (ring[2 * j], ring[2 * j + 1]);
                    y_min = y_min.min(y0);
                    y_max = y_max.max(y0);
                    if y0 != y1 {
                        edges.push((x0, y0, x1, y1));
                    }
                }
            }
            // even-odd scanline fill at pixel centres, so shared edges tile without gaps
            let y_lo = y_min.max(0);
            let y_hi = y_max.min(h as i32 - 1);
            for y in y_lo..=y_hi {
                let yc = y as f64 + 0.5;
                xs.clear();
                for &(x0, y0, x1, y1) in &edges {
                    let (ya, yb) = if y0 < y1 { (y0 as f64, y1 as f64) } else { (y1 as f64, y0 as f64) };
                    if yc >= ya && yc < yb {
                        let t = (yc - y0 as f64) / (y1 - y0) as f64;
                        xs.push(x0 as f64 + t * (x1 - x0) as f64);
                    }
                }
                xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
                for pair in xs.chunks_exact(2) {
                    let a = ((pair[0] - 0.5).ceil() as i32).max(0);
                    let b = ((pair[1] - 0.5).ceil() as i32).min(w as i32);
                    for x in a..b {
                        ids[y as usize * w + x as usize] = id as u16;
                    }
                }
            }
        }

        // adjacency: touching pixels, plus a one-pixel sea slit between mismatched borders
        let mut pairs: Vec<u32> = Vec::new();
        let mut add = |a: u16, b: u16| {
            if a != b {
                let (lo, hi) = if a < b { (a, b) } else { (b, a) };
                let key = ((lo as u32) << 16) | hi as u32;
                if pairs.last() != Some(&key) {
                    pairs.push(key);
                }
            }
        };
        for y in 0..h {
            for x in 0..w {
                let a = ids[y * w + x];
                if a == SEA {
                    continue;
                }
                if x + 1 < w {
                    let b = ids[y * w + x + 1];
                    if b != SEA {
                        add(a, b);
                    } else if x + 2 < w {
                        let c = ids[y * w + x + 2];
                        if c != SEA {
                            add(a, c);
                        }
                    }
                }
                if y + 1 < h {
                    let b = ids[(y + 1) * w + x];
                    if b != SEA {
                        add(a, b);
                    } else if y + 2 < h {
                        let c = ids[(y + 2) * w + x];
                        if c != SEA {
                            add(a, c);
                        }
                    }
                }
            }
        }
        pairs.sort_unstable();
        pairs.dedup();
        let mut adj_start = vec![0u32; n + 1];
        for &k in &pairs {
            adj_start[(k >> 16) as usize + 1] += 1;
            adj_start[(k & 0xFFFF) as usize + 1] += 1;
        }
        for i in 0..n {
            adj_start[i + 1] += adj_start[i];
        }
        let mut fill = adj_start.clone();
        let mut adj = vec![0u16; adj_start[n] as usize];
        for &k in &pairs {
            let a = (k >> 16) as usize;
            let b = (k & 0xFFFF) as usize;
            adj[fill[a] as usize] = b as u16;
            fill[a] += 1;
            adj[fill[b] as usize] = a as u16;
            fill[b] += 1;
        }
        World { w, h, n, ids, adj_start, adj }
    }

    /// Province under a world pixel, searching a few pixels out so coastlines are forgiving. -1 if none.
    pub fn pick(&self, x: i32, y: i32) -> i32 {
        for r in 0..=3i32 {
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dy.abs()) != r {
                        continue;
                    }
                    let (px, py) = (x + dx, y + dy);
                    if px < 0 || py < 0 || px >= self.w as i32 || py >= self.h as i32 {
                        continue;
                    }
                    let v = self.ids[py as usize * self.w + px as usize];
                    if v != SEA {
                        return v as i32;
                    }
                }
            }
        }
        -1
    }

    pub fn degree(&self, p: usize) -> u32 {
        self.adj_start[p + 1] - self.adj_start[p]
    }

    pub fn neighbours(&self, p: usize) -> Vec<u16> {
        self.adj[self.adj_start[p] as usize..self.adj_start[p + 1] as usize].to_vec()
    }

    /// Supply flood fill. owner[i] is the owner index of province i, caps[o] is owner o's capital
    /// province or -1. Returns 1 for every province connected to its owner's capital through
    /// provinces of the same owner, else 0.
    pub fn supply(&self, owner: &[u16], caps: &[i32]) -> Vec<u8> {
        let mut ok = vec![0u8; self.n];
        let mut q: Vec<u16> = Vec::new();
        for &c in caps {
            if c >= 0 && ok[c as usize] == 0 {
                ok[c as usize] = 1;
                q.push(c as u16);
            }
        }
        let mut head = 0;
        while head < q.len() {
            let p = q[head] as usize;
            head += 1;
            for k in self.adj_start[p]..self.adj_start[p + 1] {
                let m = self.adj[k as usize] as usize;
                if ok[m] == 0 && owner[m] == owner[p] {
                    ok[m] = 1;
                    q.push(m as u16);
                }
            }
        }
        ok
    }
}
