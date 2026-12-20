package ipxe

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math"
)

func RenderBackgroundPNG(theme string) ([]byte, error) {
	const w, h = 1024, 768
	img := image.NewRGBA(image.Rect(0, 0, w, h))

	var topCol, botCol, accentCol, gridCol color.RGBA
	switch theme {
	case "ocean":
		topCol = color.RGBA{8, 22, 38, 255}
		botCol = color.RGBA{4, 10, 20, 255}
		accentCol = color.RGBA{6, 182, 212, 255}
		gridCol = color.RGBA{18, 42, 68, 255}
	case "emerald":
		topCol = color.RGBA{8, 26, 20, 255}
		botCol = color.RGBA{5, 12, 10, 255}
		accentCol = color.RGBA{16, 185, 129, 255}
		gridCol = color.RGBA{16, 48, 36, 255}
	default:
		topCol = color.RGBA{15, 20, 38, 255}
		botCol = color.RGBA{7, 9, 18, 255}
		accentCol = color.RGBA{99, 102, 241, 255}
		gridCol = color.RGBA{26, 33, 58, 255}
	}

	for y := 0; y < h; y++ {
		t := float64(y) / float64(h-1)
		r := uint8(float64(topCol.R)*(1-t) + float64(botCol.R)*t)
		g := uint8(float64(topCol.G)*(1-t) + float64(botCol.G)*t)
		b := uint8(float64(topCol.B)*(1-t) + float64(botCol.B)*t)

		for x := 0; x < w; x++ {
			c := color.RGBA{r, g, b, 255}
			if (x%48 == 0 || y%48 == 0) && y > 64 {
				c = gridCol
			}
			img.SetRGBA(x, y, c)
		}
	}

	for y := 0; y < 56; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, color.RGBA{10, 14, 26, 255})
		}
	}
	for y := 54; y < 57; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, accentCol)
		}
	}

	drawBrand(img, accentCol)
	drawBoxBorder(img, 56, 84, w-56, h-56, accentCol)

	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func drawBoxBorder(img *image.RGBA, x0, y0, x1, y1 int, col color.RGBA) {
	dim := color.RGBA{col.R / 2, col.G / 2, col.B / 2, 255}
	for x := x0; x <= x1; x++ {
		img.SetRGBA(x, y0, dim)
		img.SetRGBA(x, y1, dim)
	}
	for y := y0; y <= y1; y++ {
		img.SetRGBA(x0, y, dim)
		img.SetRGBA(x1, y, dim)
	}
}

// The same mountain mark as the web console. Render at four samples per
// axis to keep the diagonals and the wordmark crisp in the BIOS framebuffer.
func drawBrand(img *image.RGBA, accent color.RGBA) {
	const scale = 4
	const x0, y0 = 24, 10
	area := image.Rect(0, 0, 124*scale, 36*scale)
	layer := image.NewRGBA(area)
	white := color.RGBA{245, 249, 255, 255}
	stroke := func(c color.RGBA, width float64, points ...float64) {
		for i := 2; i < len(points); i += 2 {
			x, y := points[i-2], points[i-1]
			dx, dy := points[i]-x, points[i+1]-y
			n := int(math.Ceil(math.Hypot(dx, dy)*scale)) + 1
			radius := int(math.Round(width * scale / 2))
			for step := 0; step <= n; step++ {
				f := float64(step) / float64(n)
				cx, cy := int((x+dx*f)*scale), int((y+dy*f)*scale)
				for u := -radius; u <= radius; u++ {
					for v := -radius; v <= radius; v++ {
						if u*u+v*v <= radius*radius {
							layer.SetRGBA(cx+u, cy+v, c)
						}
					}
				}
			}
		}
	}
	stroke(accent, 5.4, 3, 25, 13, 8, 14, 7, 16, 7, 17, 8, 19.5, 12)
	stroke(accent, 5.4, 11, 29, 24, 7, 25, 6, 27, 6, 28, 7, 39, 25)
	stroke(accent, 5.4, 21, 29, 27, 19, 33, 29)
	stroke(white, 4, 54, 28, 54, 7, 64, 22, 74, 7, 74, 28)
	stroke(white, 4, 82, 14, 82, 28)
	stroke(white, 4.6, 82, 7, 82, 7)
	stroke(white, 3.7, 102, 15, 99, 13, 93, 13, 90, 15, 90, 18, 92, 20, 100, 22, 102, 24, 102, 26, 99, 28, 93, 28, 90, 26)
	stroke(white, 4, 112, 8, 112, 25, 114, 28, 119, 28)
	stroke(white, 3.6, 108, 14, 118, 14)
	for y := 0; y < area.Dy()/scale; y++ {
		for x := 0; x < area.Dx()/scale; x++ {
			var r, g, b int
			for v := 0; v < scale; v++ {
				for u := 0; u < scale; u++ {
					c := layer.RGBAAt(x*scale+u, y*scale+v)
					if c.A == 0 {
						c = img.RGBAAt(x+x0, y+y0)
					}
					r += int(c.R)
					g += int(c.G)
					b += int(c.B)
				}
			}
			const n = scale * scale
			img.SetRGBA(x+x0, y+y0, color.RGBA{uint8(r / n), uint8(g / n), uint8(b / n), 255})
		}
	}
}
