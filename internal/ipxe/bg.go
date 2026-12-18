package ipxe

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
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

	drawCircle(img, 32, 28, 12, accentCol)
	drawCircle(img, 46, 26, 14, accentCol)
	drawCircle(img, 60, 29, 11, accentCol)
	for y := 28; y <= 40; y++ {
		for x := 24; x <= 68; x++ {
			img.SetRGBA(x, y, accentCol)
		}
	}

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

func drawCircle(img *image.RGBA, cx, cy, r int, col color.RGBA) {
	r2 := r * r
	for dy := -r; dy <= r; dy++ {
		for dx := -r; dx <= r; dx++ {
			if dx*dx+dy*dy <= r2 {
				img.SetRGBA(cx+dx, cy+dy, col)
			}
		}
	}
}
