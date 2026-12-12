package main

import "math"

type vec3 struct{ x, y, z float32 }

func v3(x, y, z float32) vec3     { return vec3{x, y, z} }
func (a vec3) add(b vec3) vec3    { return vec3{a.x + b.x, a.y + b.y, a.z + b.z} }
func (a vec3) sub(b vec3) vec3    { return vec3{a.x - b.x, a.y - b.y, a.z - b.z} }
func (a vec3) mul(s float32) vec3 { return vec3{a.x * s, a.y * s, a.z * s} }
func (a vec3) dot(b vec3) float32 { return a.x*b.x + a.y*b.y + a.z*b.z }
func (a vec3) cross(b vec3) vec3 {
	return vec3{a.y*b.z - a.z*b.y, a.z*b.x - a.x*b.z, a.x*b.y - a.y*b.x}
}

func (a vec3) norm() vec3 {
	l := sqrt(a.dot(a))
	if l == 0 {
		return a
	}
	return a.mul(1 / l)
}

func sqrt(x float32) float32 { return float32(math.Sqrt(float64(x))) }
func sin(x float32) float32  { return float32(math.Sin(float64(x))) }
func cos(x float32) float32  { return float32(math.Cos(float64(x))) }

func clamp(x, lo, hi float32) float32 {
	if x < lo {
		return lo
	}
	if x > hi {
		return hi
	}
	return x
}

func clampi(x, lo, hi int) int {
	if x < lo {
		return lo
	}
	if x > hi {
		return hi
	}
	return x
}

func hash(x uint32) uint32 {
	x ^= x >> 16
	x *= 0x7feb352d
	x ^= x >> 15
	x *= 0x846ca68b
	x ^= x >> 16
	return x
}

func rgb(c uint32) (float32, float32, float32) {
	return float32(c>>16&255) / 255, float32(c>>8&255) / 255, float32(c&255) / 255
}

func pack(r, g, b float32) uint32 {
	ri := uint32(clamp(r, 0, 1)*255 + 0.5)
	gi := uint32(clamp(g, 0, 1)*255 + 0.5)
	bi := uint32(clamp(b, 0, 1)*255 + 0.5)
	return ri<<16 | gi<<8 | bi
}

func shade(c uint32, k float32) uint32 {
	r, g, b := rgb(c)
	return pack(r*k, g*k, b*k)
}

func mix(a, b uint32, t float32) uint32 {
	ar, ag, ab := rgb(a)
	br, bg, bb := rgb(b)
	return pack(ar+(br-ar)*t, ag+(bg-ag)*t, ab+(bb-ab)*t)
}
