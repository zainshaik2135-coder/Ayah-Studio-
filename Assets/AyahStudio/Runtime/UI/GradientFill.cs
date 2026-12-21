using UnityEngine;
using UnityEngine.UIElements;

namespace AyahStudio.UI
{
    /// <summary>
    /// A solid rounded fill whose green-to-teal colours drift slowly sideways. Lies behind a button's
    /// own children. One small mesh: columns carry the colours, a one-pixel fading rim smooths the edge.
    /// </summary>
    public sealed class GradientFill : VisualElement
    {
        private const float CycleSeconds = 5f;
        private const int CornerSteps = 8, MiddleSteps = 24;
        private const int Columns = 2 * CornerSteps + MiddleSteps + 1;

        // The logo's green (#689677) with its darker shades plus a teal neighbour; the last stop leads back to the first.
        private static readonly Color32[] Stops =
        {
            new Color32(0x3B, 0x66, 0x50, 255), new Color32(0x56, 0x84, 0x68, 255),
            new Color32(0x68, 0x96, 0x77, 255), new Color32(0x3C, 0x7C, 0x76, 255),
        };

        private readonly float _radius;

        public GradientFill(float radius)
        {
            _radius = radius;
            AddToClassList("gradient-fill");
            pickingMode = PickingMode.Ignore;
            generateVisualContent += Draw;
            schedule.Execute(MarkDirtyRepaint).Every(33);
        }

        /// <summary>Colour at a place in the endless loop (1 = one full round).</summary>
        public static Color ColourAt(float place)
        {
            float at = Mathf.Repeat(place, 1f) * Stops.Length;
            int i = Mathf.Min((int)at, Stops.Length - 1);
            return Color.Lerp(Stops[i], Stops[(i + 1) % Stops.Length], Mathf.SmoothStep(0f, 1f, at - i));
        }

        private void Draw(MeshGenerationContext context)
        {
            float w = contentRect.width, h = contentRect.height;
            if (w < 2f || h < 2f) return;
            float r = Mathf.Min(_radius, Mathf.Min(w, h) / 2f);
            float rim = 0.5f / Mathf.Max(1f, scaledPixelsPerPoint);
            float phase = Mathf.Repeat(Time.realtimeSinceStartup / CycleSeconds, 1f);

            // Per column: outer top, inner top, inner bottom, outer bottom.
            var mesh = context.Allocate(Columns * 4, ((Columns - 1) * 3 + 2) * 6);
            for (int c = 0; c < Columns; c++)
            {
                // (nx, ny) points outwards along the top edge; the bottom edge mirrors it.
                float x, nx, ny, y;
                if (c <= CornerSteps || c >= CornerSteps + MiddleSteps)
                {
                    bool left = c <= CornerSteps;
                    int step = left ? c : Columns - 1 - c;
                    float angle = step / (float)CornerSteps * Mathf.PI / 2f;
                    nx = -Mathf.Cos(angle);
                    ny = -Mathf.Sin(angle);
                    x = r + nx * r;
                    y = r + ny * r;
                    if (!left) { x = w - x; nx = -nx; }
                }
                else
                {
                    x = Mathf.Lerp(r, w - r, (c - CornerSteps) / (float)MiddleSteps);
                    nx = 0f; ny = -1f; y = 0f;
                }
                Color solid = ColourAt(0.6f * x / w - phase);
                Color clear = solid;
                clear.a = 0f;
                void Vertex(float vx, float vy, Color tint) => mesh.SetNextVertex(new UnityEngine.UIElements.Vertex
                    { position = new Vector3(vx, vy, UnityEngine.UIElements.Vertex.nearZ), tint = tint });
                Vertex(x + nx * rim, y + ny * rim, clear);
                Vertex(x - nx * rim, y - ny * rim, solid);
                Vertex(x - nx * rim, h - y + ny * rim, solid);
                Vertex(x + nx * rim, h - y - ny * rim, clear);
            }

            // Corners in clockwise order on screen (y runs down).
            void Quad(int topLeft, int topRight, int bottomRight, int bottomLeft)
            {
                mesh.SetNextIndex((ushort)topLeft); mesh.SetNextIndex((ushort)topRight); mesh.SetNextIndex((ushort)bottomRight);
                mesh.SetNextIndex((ushort)bottomRight); mesh.SetNextIndex((ushort)bottomLeft); mesh.SetNextIndex((ushort)topLeft);
            }
            for (int c = 0; c < Columns - 1; c++)
            {
                int a = c * 4, b = a + 4;
                for (int row = 0; row < 3; row++) Quad(a + row, b + row, b + row + 1, a + row + 1);
            }
            // The straight sides between the corners.
            int end = (Columns - 1) * 4;
            Quad(0, 1, 2, 3);
            Quad(end + 1, end, end + 3, end + 2);
        }
    }
}
