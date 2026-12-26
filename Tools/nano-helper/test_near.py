import http.client, tempfile, unittest
from pathlib import Path
from near import Near

SITE = "https://ayahstudio.web.app"


class T(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.d = Path(self.t.name); self.n = Near(self.d / "kept", [SITE], 18768); self.s = self.n.start()
        self.body = bytes(range(256)) * 9000; self.k = self.put("job1")
        (self.d / "secret.txt").write_text("no")

    def tearDown(self): self.s.shutdown(); self.s.server_close(); self.t.cleanup()

    def put(self, job): f = self.d / "x.mp4"; f.write_bytes(self.body); return self.n.keep(job, f)

    def ask(self, path, method="GET", host="127.0.0.1:18768", origin=SITE):
        c = http.client.HTTPConnection("127.0.0.1", 18768, timeout=5); c.request(method, path, headers={"Host": host, **({"Origin": origin} if origin else {})})
        r = c.getresponse(); b = r.read(); c.close(); return r.status, r.headers, b

    def name(self): return "/" + self.k["url"].split("/")[-1]

    def test_the_site_gets_it_whole(self):
        s, h, b = self.ask(self.name()); self.assertEqual((s, b, h["Access-Control-Allow-Origin"]), (200, self.body, SITE)); self.assertEqual(self.k["size"], len(self.body))
        s, h, _ = self.ask(self.name(), "OPTIONS"); self.assertEqual((s, h["Access-Control-Allow-Private-Network"]), (204, "true"))

    def test_strangers_are_refused(self):
        for o in (None, "null", "https://evil.example", SITE + ".evil.example", "http://ayahstudio.web.app"):
            for m in ("GET", "OPTIONS"):
                s, h, b = self.ask(self.name(), m, origin=o); self.assertEqual((s, b, h["Access-Control-Allow-Origin"]), (403, b"", None), o)
        self.assertEqual(self.ask(self.name(), host="evil.example:18768")[0], 403)

    def test_only_with_the_password(self):
        for p in ("/", "/job1", "/job1." + "0" * 32, "/../secret.txt", "/..%2fsecret.txt", "/..\\secret.txt", self.name() + "/", self.name() + "?x"): self.assertEqual(self.ask(p)[0], 404, p)

    def test_again_and_dropped(self):
        old = self.name(); self.k = self.put("job1"); self.assertEqual(self.ask(old)[0], 404); self.assertEqual(self.ask(self.name())[0], 200)
        self.put("job2"); self.assertEqual(self.n.jobs(), {"job1", "job2"}); self.n.drop("job1"); self.assertEqual((self.n.jobs(), self.ask(self.name())[0]), ({"job2"}, 404))


if __name__ == "__main__": unittest.main()
