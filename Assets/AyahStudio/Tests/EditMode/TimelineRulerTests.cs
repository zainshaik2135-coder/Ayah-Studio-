using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using AyahStudio.Editor;

namespace AyahStudio.Tests.EditMode
{
    public class TimelineRulerTests
    {
        [Test]
        public void TickStep_Keeps_Labels_At_Least_Min_Spacing_Apart()
        {
            // At 16 px/s a 2s step would only be 32px apart; the next candidate (5s = 80px) wins.
            Assert.AreEqual(5, TimelineRuler.TickStep(60, 16f), 1e-9);
            Assert.AreEqual(0.5, TimelineRuler.TickStep(120, 200f), 1e-9);
        }

        [Test]
        public void TickStep_Falls_Back_On_Degenerate_Input()
        {
            Assert.AreEqual(1, TimelineRuler.TickStep(0, 16f), 1e-9);
            Assert.AreEqual(1, TimelineRuler.TickStep(-3, 16f), 1e-9);
            Assert.AreEqual(1, TimelineRuler.TickStep(10, 0f), 1e-9);
        }

        [Test]
        public void Ticks_Start_At_Zero_And_Never_Exceed_Duration()
        {
            Assert.AreEqual(new List<double> { 0 }, TimelineRuler.Ticks(0, 16f));
            Assert.AreEqual(new List<double> { 0, 5, 10 }, TimelineRuler.Ticks(10, 16f));
            Assert.AreEqual(new List<double> { 0, 5, 10 }, TimelineRuler.Ticks(12, 16f));
            Assert.AreEqual(new List<double> { 0, 5, 10, 15 }, TimelineRuler.Ticks(15, 16f));
            Assert.LessOrEqual(Ticks(300).Last(), 300d);
            Assert.GreaterOrEqual(Ticks(300).First(), 0d);
        }

        [Test]
        public void Ticks_Are_Equally_Spaced_By_The_Chosen_Step()
        {
            var ticks = Ticks(120);
            double step = TimelineRuler.TickStep(120, 16f);
            for (int i = 1; i < ticks.Count; i++)
                Assert.AreEqual(step, ticks[i] - ticks[i - 1], 1e-9);
        }

        private static List<double> Ticks(double duration) => TimelineRuler.Ticks(duration, 16f);

        // ---- Empty / degenerate timelines: the garbled ruler regression -------------------

        [Test]
        public void Ticks_On_An_Empty_Timeline_Produce_A_Single_Zero()
        {
            // Bug 1: no media means no duration. The old call site fed this straight into a loop,
            // which is what covered the ruler in stray "0"/"1" characters.
            Assert.AreEqual(new List<double> { 0 }, TimelineRuler.Ticks(0, 16f));
        }

        [Test]
        public void Ticks_Reject_NaN_And_Infinite_Durations()
        {
            foreach (double duration in new[] { double.NaN, double.PositiveInfinity, -double.NaN })
            {
                Assert.AreEqual(new List<double> { 0 }, TimelineRuler.Ticks(duration, 16f),
                    $"duration {duration} must not enumerate ticks");
                Assert.AreEqual(1, TimelineRuler.TickStep(duration, 16f), 1e-9);
            }
        }

        [Test]
        public void Ticks_Are_Bounded_Even_For_A_Huge_Range()
        {
            // A tiny step over a huge range must stop at the cap instead of looping forever. The
            // ruler itself never asks for more than one screen (~75 labels at 16 px/s).
            Assert.AreEqual(TimelineRuler.MaxTicks, TimelineRuler.Ticks(1e9, 1e6f).Count);
            Assert.LessOrEqual(TimelineRuler.Ticks(120, 16f).Count, TimelineRuler.MaxTicks);
        }

        [Test]
        public void TicksInRange_Is_Empty_Without_A_Duration()
        {
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, 0, 16f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, double.NaN, 16f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, double.PositiveInfinity, 16f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, -5, 16f));
        }

        [Test]
        public void TicksInRange_Rejects_Degenerate_Windows_And_Scales()
        {
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, 60, 0f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, 120, 60, float.NaN));
            Assert.IsEmpty(TimelineRuler.TicksInRange(120, 0, 60, 16f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(double.NaN, 120, 60, 16f));
            Assert.IsEmpty(TimelineRuler.TicksInRange(0, double.PositiveInfinity, 60, 16f));
        }

        [Test]
        public void TicksInRange_Returns_The_Window_Aligned_To_The_Step_Grid()
        {
            // 60s of media at 16 px/s -> 5s labels. A window around 0:00 shows -5, 0, 5, 10...
            var window = TimelineRuler.TicksInRange(-4, 11, 60, 16f);
            CollectionAssert.AreEqual(new[] { -5, 0, 5, 10 }, window);

            // Panning the same window only changes WHICH ticks are visible, never their phases.
            var panned = TimelineRuler.TicksInRange(6, 21, 60, 16f);
            CollectionAssert.AreEqual(new[] { 5, 10, 15, 20 }, panned);
        }

        [Test]
        public void TicksInRange_Never_Spaces_Labels_Closer_Than_Min_Spacing()
        {
            // From one second to ten hours: the step adapts, so labels can never overlap at 16 px/s.
            foreach (double duration in new[] { 0.5, 1.0, 4.0, 9.5, 60.0, 600.0, 36000.0 })
            {
                var window = TimelineRuler.TicksInRange(0, 300, duration, 16f);
                Assert.IsNotEmpty(window, $"duration {duration} should still be labelled");
                for (int i = 1; i < window.Count; i++)
                    Assert.GreaterOrEqual((window[i] - window[i - 1]) * 16f,
                        TimelineRuler.MinTickSpacingPixels - 1e-3,
                        $"duration {duration}: labels {window[i - 1]} and {window[i]} overlap");
            }
        }

        [Test]
        public void TicksInRange_Is_Capped()
        {
            // 16 px/s forces the smallest step; a two-million-second window would be ~4M labels.
            Assert.AreEqual(TimelineRuler.MaxTicks,
                TimelineRuler.TicksInRange(0, 2e6, 1e7, 16f).Count);
        }
    }
}
