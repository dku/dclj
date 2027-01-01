| Workload | entries | blocks | structure | changed | changed bytes | saved | overhead |
|---|---|---|---|---|---|---|---|
| flat-map-4 | 4 | 1 | 85 B | 1 blk | 85 B | 1.0x | 1.00x |
| flat-map-8 | 8 | 1 | 165 B | 1 blk | 165 B | 1.0x | 1.00x |
| flat-map-16 | 16 | 5 | 516 B | 2 blk | 361 B | 0.9x | 1.56x |
| flat-map-32 | 32 | 22 | 1.6 kB | 3 blk | 787 B | 0.8x | 2.38x |
| flat-map-64 | 64 | 29 | 2.6 kB | 3 blk | 958 B | 1.4x | 1.93x |
| flat-map-256 | 256 | 58 | 8.2 kB | 3 blk | 1.2 kB | 4.5x | 1.48x |
| flat-map-1024 | 1,024 | 712 | 53.5 kB | 4 blk | 1.8 kB | 12x | 2.38x |
| flat-map-4096 | 4,096 | 1,284 | 150.9 kB | 4 blk | 2.3 kB | 41x | 1.62x |
| flat-map-16384 | 16,384 | 5,211 | 617.6 kB | 4 blk | 2.5 kB | 151x | 1.62x |
| flat-map-65536 | 65,536 | 31,385 | 2.94 MB | 5 blk | 3.1 kB | 502x | 1.88x |
| flat-map-262144 | 262,144 | 62,654 | 9.33 MB | 5 blk | 3.5 kB | 1848x | 1.45x |
| flat-map-100k (insert) | 100,000 | 36,807 | 4.03 MB | 5 blk | 3.3 kB | 734x | 1.69x |
| flat-map-100k (dissoc) | 100,000 | 36,807 | 4.03 MB | 5 blk | 3.2 kB | 741x | 1.69x |
| records-50k (one field) | 50,000 | 177,925 | 19.60 MB | 8 blk | 3.6 kB | 3337x | 1.64x |
| records-50k-batch200 (200 updates) | 50,000 | 179,534 | 20.29 MB | 1609 blk | 689.2 kB | 3476x | 1.69x |
| vector-1M (tail) | 1,000,000 | 32,260 | 11.13 MB | 2 blk | 372 B | 24194x | 1.24x |
| vector-1M (middle) | 1,000,000 | 32,260 | 11.13 MB | 5 blk | 3.5 kB | 2540x | 1.24x |
| nested-tree (leaf) | 1,728 | 471 | 200.7 kB | 7 blk | 2.4 kB | 76x | 1.12x |
