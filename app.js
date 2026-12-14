(function () {
  "use strict";
  var B = window.BioReview;
  document.body.dataset.course = B.id;
  var app = document.getElementById("app");
  var byId = {};
  B.questions.forEach(function (q) {
    byId[q.id] = q;
  });
  var RESULTS_KEY = B.id === "biology" ? "bioReview.results.v1" : "geoReview.results.v1";
  var CURRENT_KEY = B.id === "biology" ? "bioReview.current.v1" : "geoReview.current.v1";
  var MAX_RESULTS = 50;

  // ---------- storage (this device only) ----------
  var storageOk = true;
  function read(key) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      storageOk = false;
      return null;
    }
  }
  function write(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
      storageOk = true;
      return true;
    } catch (e) {
      storageOk = false;
      return false;
    }
  }
  function newId() {
    return window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : "a" + Date.now() + Math.random().toString(16).slice(2);
  }

  // ---------- state ----------
  var state = {
    tab: "review",
    unit: "all",
    search: "",
    format: "quick",
    test: null,
    confirmFinish: false,
    saved: null,
    results: [],
  };
  var storedResults = read(RESULTS_KEY);
  if (Array.isArray(storedResults)) state.results = storedResults;
  var storedTest = read(CURRENT_KEY);
  if (storedTest && Array.isArray(storedTest.ids)) {
    var items = storedTest.ids
      .map(function (id) {
        return byId[id];
      })
      .filter(Boolean);
    if (items.length === storedTest.ids.length && items.length > 0 &&
        new Set(storedTest.ids).size === items.length &&
        items.every(function(q) {
          var opts = (storedTest.options || {})[q.id];
          return Array.isArray(opts) && opts.length === 4 && new Set(opts).size === 4 &&
            opts.every(function(a) { return [q.answer].concat(q.distractors).includes(a); }) &&
            (!(storedTest.answers || {})[q.id] || opts.includes(storedTest.answers[q.id]));
        })) {
      state.test = {
        attemptId: storedTest.attemptId || newId(),
        label: storedTest.label || "Practice test",
        items: items,
        options: storedTest.options || {},
        answers: storedTest.answers || {},
        index: Math.max(0, Math.min(Number.isInteger(storedTest.index) ? storedTest.index : 0, items.length - 1)),
        finished: false,
      };
      state.tab = "practice";
    }
  }

  function persistTest() {
    var t = state.test;
    if (!t || t.finished) return write(CURRENT_KEY, null);
    write(CURRENT_KEY, {
      attemptId: t.attemptId,
      label: t.label,
      ids: t.items.map(function (q) {
        return q.id;
      }),
      options: t.options,
      answers: t.answers,
      index: t.index,
    });
  }

  // ---------- tiny DOM helper ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else if (k === "disabled" || k === "checked" || k === "open") el[k] = !!v;
        else if (k === "value") el.value = v;
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) {
      add(el, c);
    });
    else el.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }
  function unitTitle(id) {
    var u = B.units.filter(function (x) {
      return x.id === id;
    })[0];
    return u ? u.title : "";
  }
  function set(patch, focusSelector) {
    Object.keys(patch).forEach(function (k) {
      state[k] = patch[k];
    });
    render();
    if (focusSelector) {
      var el = app.querySelector(focusSelector);
      if (el) el.focus();
    }
  }

  // ---------- actions ----------
  function start(items, label) {
    if (!items) {
      var full = state.format === "full";
      items = B.selectQuestions(state.unit, full);
      label =
        state.unit !== "all"
          ? unitTitle(state.unit) + " test"
          : full
            ? "Full review"
            : "20-question mixed test";
    }
    var options = {};
    items.forEach(function (q) {
      options[q.id] = B.shuffle([q.answer].concat(q.distractors));
    });
    state.test = {
      attemptId: newId(),
      label: label,
      items: items,
      options: options,
      answers: {},
      index: 0,
      finished: false,
    };
    persistTest();
    set({ tab: "practice", confirmFinish: false, saved: null }, "#question-title");
    window.scrollTo(0, 0);
  }
  function answeredCount() {
    return state.test ? Object.keys(state.test.answers).length : 0;
  }
  function goTo(index) {
    state.test.index = index;
    persistTest();
    set({}, "#question-title");
  }
  function finish() {
    var t = state.test;
    if (!t || t.finished) return;
    if (answeredCount() < t.items.length && !state.confirmFinish) {
      return set({ confirmFinish: true }, "#submit-anyway");
    }
    t.finished = true;
    var grade = B.gradeTest(t.items, t.answers);
    var exists = state.results.some(function (r) {
      return r.id === t.attemptId;
    });
    var saved = true;
    if (!exists) {
      state.results.unshift({
        id: t.attemptId,
        date: new Date().toISOString(),
        label: t.label,
        correct: grade.correct,
        total: grade.total,
        percent: grade.percent,
        units: B.units
          .map(function (u) {
            var subset = t.items.filter(function (q) {
              return q.unit === u.id;
            });
            return { id: u.id, correct: B.gradeTest(subset, t.answers).correct, total: subset.length };
          })
          .filter(function (u) {
            return u.total > 0;
          }),
        missed: grade.missed.map(function (q) {
          return q.id;
        }),
      });
      state.results = state.results.slice(0, MAX_RESULTS);
      saved = write(RESULTS_KEY, state.results);
    }
    write(CURRENT_KEY, null);
    set({ confirmFinish: false, saved: saved }, "#score");
    window.scrollTo(0, 0);
  }


  var figureNumber = 0;
  function figure(q) {
    if (!q.figure) return null;
    var f = q.figure, ns = "http://www.w3.org/2000/svg";
    function svg(tag, attrs) {
      var el = document.createElementNS(ns, tag);
      Object.keys(attrs).forEach(function(k) { el.setAttribute(k, attrs[k]); });
      return el;
    }
    var root = svg("svg", {role:"img", "aria-label":f.alt, viewBox:"0 0 " + f.w + " " + f.h, class:"geometry-figure", style:"max-width:"+f.w+"px"});
    var id = "arrow-" + (++figureNumber), defs=svg("defs",{});
    var marker=svg("marker",{id:id,viewBox:"0 0 10 10",refX:8,refY:5,markerWidth:7,markerHeight:7,orient:"auto-start-reverse"});
    marker.appendChild(svg("path",{d:"M0 0 10 5 0 10z",fill:"currentColor"}));
    defs.appendChild(marker); root.appendChild(defs);
    f.shapes.forEach(function(s) {
      var el;
      if(s.t === "line") {
        var a={x1:s.a[0],y1:s.a[1],x2:s.b[0],y2:s.b[1],stroke:"currentColor","stroke-width":s.faint?0.5:1.75,opacity:s.faint?0.25:1};
        if(s.arrows) a["marker-end"]="url(#"+id+")";
        if(s.arrows === "both") a["marker-start"]="url(#"+id+")";
        el=svg("line",a);
      } else if(s.t === "dot") el=svg("circle",{cx:s.at[0],cy:s.at[1],r:4,fill:"currentColor"});
      else if(s.t === "poly") el=svg("polygon",{points:s.pts.map(function(p){return p.join(",");}).join(" "),fill:"currentColor","fill-opacity":s.fill?0.14:0,stroke:"currentColor","stroke-width":1.75,"stroke-linejoin":"round"});
      else { el=svg("text",{x:s.at[0],y:s.at[1],"text-anchor":s.anchor||"middle","font-size":13,"font-weight":600,fill:"currentColor"}); el.textContent=s.s; }
      root.appendChild(el);
    });
    return root;
  }
  window.addEventListener("beforeunload",function(e) {
    if(state.test && !state.test.finished && !storageOk) { e.preventDefault(); e.returnValue=""; }
  });

  // ---------- views ----------
  function unitFilter() {
    function b(id, title) {
      return h(
        "button",
        {
          type: "button",
          class: "btn " + (state.unit === id ? "" : "outline"),
          "aria-pressed": String(state.unit === id),
          onclick: function () {
            set({ unit: id });
          },
        },
        title,
      );
    }
    return h(
      "div",
      { class: "row", role: "group", "aria-label": B.title + " topics" },
      b("all", "All topics"),
      B.units.map(function (u) {
        return b(u.id, u.title);
      }),
    );
  }

  function everydayExample(q) {
    return h("div", { class: "example" },
      h("p", null, h("strong", null, B.id === "biology" ? "Everyday example" : "Quick way to see it")),
      h("ol", null, B.examples[q.id].map(function (step) {
        return h("li", null, step);
      }))
    );
  }

  function textbookSource(q) {
    return [
      h("p", { class: "muted xs", style: "margin-top:0.5rem" }, B.id === "biology" ? "Textbook: " + B.textbook + ", " + q.ref : "Skill: " + q.ref + " — same skill as " + q.source + " on the teacher’s review, with new numbers"),
      q.note && h("p", { style: "margin-top:0.5rem" }, h("strong", null, "Heads-up: "), q.note),
    ];
  }

  function questionList() {
    var term = state.search.toLowerCase();
    var visible = B.questions.filter(function (q) {
      return (
        (state.unit === "all" || q.unit === state.unit) &&
        (q.prompt + " " + q.answer).toLowerCase().indexOf(term) !== -1
      );
    });
    var box = h("div", { id: "question-list" });
    add(
      box,
      h(
        "div",
        { class: "list" },
        visible.map(function (q) {
          return h(
            "details",
            null,
            h("summary", null, h("span", { class: "bio" }, q.source + "  "), q.prompt),
            h(
              "div",
              { class: "detail-body" },
              figure(q),
              h("p", null, h("strong", null, q.answer)),
              q.explanation !== q.answer && h("p", { class: "muted" }, q.explanation),
              textbookSource(q),
              everydayExample(q),
            ),
          );
        }),
      ),
    );
    if (!visible.length) add(box, h("p", { class: "muted mt" }, "No questions match your search."));
    box.setAttribute("data-count", visible.length);
    return box;
  }

  function reviewView() {
    var selected = B.units.filter(function (u) {
      return u.id === state.unit;
    })[0];
    var count = h("span", { class: "muted small", id: "question-count", style: "font-weight:400" });
    var list = questionList();
    count.textContent = " (" + list.getAttribute("data-count") + ")";
    return [
      unitFilter(),
      h(
        "section",
        { class: "section" },
        h("h2", { class: "h2" }, selected ? selected.title : "Concept essentials"),
        h(
          "div",
          { class: "concepts" },
          (selected ? [selected] : B.units).map(function (u) {
            return h(
              "div",
              null,
              h("h3", null, u.title),
              h(
                "ul",
                null,
                u.concepts.map(function (c) {
                  return h("li", null, c);
                }),
              ),
            );
          }),
        ),
      ),
      h(
        "div",
        { class: "row between mb" },
        h("h2", { class: "h2" }, "Review questions", count),
        h("input", {
          class: "search",
          type: "search",
          "aria-label": "Search review questions",
          placeholder: "Search concepts…",
          value: state.search,
          oninput: function (e) {
            state.search = e.target.value;
            var fresh = questionList();
            document.getElementById("question-list").replaceWith(fresh);
            document.getElementById("question-count").textContent =
              " (" + fresh.getAttribute("data-count") + ")";
          },
        }),
      ),
      h(
        "p",
        { class: "muted xs mb" },
        B.id === "biology" ? "Tap a question to see its answer. Answers come from the classroom textbook, " + B.textbook + ", with the lesson and page shown under each one. Everyday examples are added explanations, not textbook text. “Heads-up” notes mark answers to check against class notes. Q61 supplies the DNA sequence for Q62–63." : "New numbers, same skills as the teacher’s review. Each answer is worked out step by step with a quick way to picture it. Diagrams are sketches, not drawn to scale.",
      ),
      list,
    ];
  }

  function setupView() {
    var selected = state.unit !== "all";
    var formats = [
      ["quick", "20-question mixed test", B.id === "biology" ? "All four topics, with extra ecology practice." : "All four chapters, with extra angle and transformation practice."],
      [
        "full",
        "Full review: " + B.questions.length + " questions",
        B.id === "biology" ? "Every question on the sheet, with textbook answers." : "One new problem for each question on the teacher’s sheet.",
      ],
    ];
    return h(
      "section",
      null,
      h("h2", { style: "font-size:1.5rem" }, "Ready for a practice run?"),
      h(
        "p",
        { class: "muted small", style: "margin:0.5rem 0 1.5rem" },
        "Multiple-choice questions with worked answers • Untimed • Answers shown after submission. Your answers and place save automatically in this browser.",
      ),
      unitFilter(),
      !selected &&
        h(
          "fieldset",
          { class: "format" },
          h("legend", { class: "sr-only" }, "Test length"),
          formats.map(function (f) {
            return h(
              "label",
              { class: "choice" + (state.format === f[0] ? " picked" : "") },
              h("input", {
                type: "radio",
                name: "format",
                value: f[0],
                checked: state.format === f[0],
                onchange: function () {
                  set({ format: f[0] }, 'input[name="format"][value="' + f[0] + '"]');
                },
              }),
              h(
                "span",
                null,
                h("strong", { style: "display:block" }, f[1]),
                h("span", { class: "muted" }, f[2]),
              ),
            );
          }),
        ),
      selected &&
        h(
          "p",
          { class: "muted small", style: "margin:1.5rem 0" },
          B.questions.filter(function (q) {
            return q.unit === state.unit;
          }).length +
            " questions in " +
            unitTitle(state.unit) +
            ".",
        ),
      h(
        "button",
        {
          type: "button",
          class: "btn lg",
          onclick: function () {
            start();
          },
        },
        "Start practice test",
      ),
    );
  }

  function testView() {
    var t = state.test;
    var q = t.items[t.index];
    var answered = answeredCount();
    var last = t.index === t.items.length - 1;
    return h(
      "section",
      null,
      h(
        "div",
        { class: "row between", style: "margin-bottom:1rem" },
        h(
          "p",
          { class: "small", style: "font-weight:700" },
          "Question " + (t.index + 1) + " of " + t.items.length,
        ),
        h("span", { class: "muted xs" }, answered + " answered"),
      ),
      h("progress", { value: answered, max: t.items.length, "aria-label": "Test progress" }),
      h("p", { class: "muted small mb", role: "status" }, storageOk ? "Autosaved — your answers and place are saved in this browser." : "Autosave failed. Keep this page open and retry saving."),
      !storageOk && h("button", { type: "button", class: "btn outline mb", onclick: function() { persistTest(); set({}); } }, "Retry autosave"),
      h(
        "div",
        { class: "question" },
        h("span", { class: "tag" }, unitTitle(q.unit) + " • " + q.source),
        h("h2", { id: "question-title", tabindex: "-1" }, q.prompt),
        figure(q),
        h(
          "fieldset",
          { class: "choices" },
          h("legend", { class: "sr-only" }, "Answer choices"),
          (t.options[q.id] || []).map(function (answer, i) {
            var picked = t.answers[q.id] === answer;
            return h(
              "label",
              { class: "choice" + (picked ? " picked" : "") },
              h("input", {
                type: "radio",
                name: "answer",
                checked: picked,
                onchange: function () {
                  t.answers[q.id] = answer;
                  persistTest();
                  set({ confirmFinish: false }, '.choices label:nth-of-type(' + (i + 1) + ") input");
                },
              }),
              h("span", null, h("strong", null, String.fromCharCode(65 + i) + ". "), answer),
            );
          }),
        ),
      ),
      h(
        "div",
        { class: "row between", style: "margin:1.5rem 0" },
        h(
          "button",
          {
            type: "button",
            class: "btn outline",
            disabled: t.index === 0,
            onclick: function () {
              goTo(t.index - 1);
            },
          },
          "← Previous",
        ),
        last
          ? h("button", { type: "button", class: "btn", onclick: finish }, "Submit test")
          : h(
              "button",
              {
                type: "button",
                class: "btn",
                onclick: function () {
                  goTo(t.index + 1);
                },
              },
              "Next →",
            ),
      ),
      h(
        "div",
        { class: "row" },
        t.items.map(function (item, i) {
          var done = !!t.answers[item.id];
          return h(
            "button",
            {
              type: "button",
              class: "btn num " + (i === t.index ? "" : done ? "soft" : "outline"),
              "aria-label": "Go to question " + (i + 1) + (done ? ", answered" : ""),
              "aria-current": i === t.index ? "step" : null,
              onclick: function () {
                goTo(i);
              },
            },
            i + 1,
          );
        }),
      ),
      h(
        "div",
        { class: "row mt" },
        h("button", { type: "button", class: "btn outline", onclick: finish }, "Finish & score"),
        h(
          "button",
          {
            type: "button",
            class: "btn ghost",
            onclick: function () {
              if (window.confirm("Discard this unfinished test?")) {
                state.test = null;
                persistTest();
                set({ confirmFinish: false });
              }
            },
          },
          "Discard test",
        ),
      ),
      state.confirmFinish &&
        h(
          "div",
          { class: "callout warn", role: "alert" },
          h(
            "p",
            { style: "margin-bottom:0.75rem" },
            t.items.length - answered + " unanswered questions will count as incorrect.",
          ),
          h(
            "div",
            { class: "row" },
            h(
              "button",
              { type: "button", class: "btn", id: "submit-anyway", onclick: finish },
              "Submit anyway",
            ),
            h(
              "button",
              {
                type: "button",
                class: "btn ghost",
                onclick: function () {
                  set({ confirmFinish: false });
                },
              },
              "Keep working",
            ),
          ),
        ),
    );
  }

  function resultView() {
    var t = state.test;
    var r = B.gradeTest(t.items, t.answers);
    return h(
      "section",
      null,
      h(
        "div",
        { class: "section", style: "margin-top:0" },
        h("span", { class: "eyebrow" }, "PRACTICE COMPLETE"),
        h("h2", { class: "score", id: "score", tabindex: "-1" }, r.percent + "%"),
        h(
          "p",
          { class: "muted" },
          r.correct + " of " + r.total + " correct • " + r.missed.length + " to review",
        ),
        h(
          "p",
          { class: "muted small", role: "status", style: "margin-top:0.75rem" },
          state.saved
            ? "Saved on this device."
            : "This browser would not save the result, so write your score down.",
        ),
        h(
          "div",
          { class: "row", style: "margin-top:1.25rem" },
          h(
            "button",
            {
              type: "button",
              class: "btn",
              onclick: function () {
                state.test = null;
                set({ confirmFinish: false });
                window.scrollTo(0, 0);
              },
            },
            "New test",
          ),
          r.missed.length > 0 &&
            h(
              "button",
              {
                type: "button",
                class: "btn outline",
                onclick: function () {
                  start(r.missed, "Missed questions retry");
                },
              },
              "Retry missed questions",
            ),
        ),
      ),
      h(
        "div",
        { class: "breakdown" },
        B.units.map(function (u) {
          var subset = t.items.filter(function (q) {
            return q.unit === u.id;
          });
          if (!subset.length) return null;
          var s = B.gradeTest(subset, t.answers);
          return h(
            "div",
            null,
            h("span", { class: "muted small" }, u.title),
            h("strong", null, s.correct + "/" + s.total),
          );
        }),
      ),
      h("h3", { class: "h2", style: "margin-bottom:0.5rem" }, "Answer review"),
      h(
        "div",
        { class: "list" },
        t.items.map(function (q) {
          var right = t.answers[q.id] === q.answer;
          return h(
            "details",
            { open: !right },
            h(
              "summary",
              null,
              h("span", { class: right ? "bio" : "bad" }, right ? "Correct  " : "Review  "),
              q.source + " • " + q.prompt,
            ),
            h(
              "div",
              { class: "detail-body" },
              h("p", { class: "muted" }, "Your answer: " + (t.answers[q.id] || "Not answered")),
              figure(q),
              h("p", null, h("strong", null, "Correct answer: "), q.answer),
              q.explanation !== q.answer && h("p", null, q.explanation),
              textbookSource(q),
              everydayExample(q),
            ),
          );
        }),
      ),
    );
  }

  function historyView() {
    var out = [h("h2", { class: "h2", style: "margin-bottom:0.5rem" }, "Recent practice tests")];
    out.push(
      h(
        "p",
        { class: "muted xs mb" },
        storageOk
          ? "Results are kept in this browser on this device only. They are not shared with other devices and will disappear if the browser’s site data is cleared."
          : "This browser is blocking saved results (for example in private browsing), so scores are not kept after the page closes.",
      ),
    );
    if (!state.results.length) {
      out.push(h("p", { class: "muted" }, "No completed tests yet."));
      return out;
    }
    out.push(
      h(
        "div",
        { class: "list" },
        state.results.map(function (r) {
          var missed = (r.missed || [])
            .map(function (id) {
              return byId[id];
            })
            .filter(Boolean);
          return h(
            "details",
            null,
            h(
              "summary",
              null,
              r.label + " — " + r.correct + "/" + r.total + " (" + r.percent + "%)",
              h(
                "span",
                { class: "muted xs", style: "display:block;font-weight:400;padding-left:1rem" },
                new Date(r.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
              ),
            ),
            h(
              "div",
              { class: "detail-body" },
              h(
                "p",
                { class: "muted" },
                (r.units || [])
                  .map(function (u) {
                    return unitTitle(u.id) + " " + u.correct + "/" + u.total;
                  })
                  .join(" • "),
              ),
              missed.length
                ? [
                    h("p", null, h("strong", null, "To review:")),
                    h(
                      "ul",
                      { style: "margin:0.25rem 0 0.75rem;padding-left:1.25rem" },
                      missed.map(function (q) {
                        return h("li", null, q.source + " • " + q.prompt, h("br"), h("span", { class: "muted" }, q.answer), figure(q), textbookSource(q), everydayExample(q));
                      }),
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        class: "btn outline",
                        onclick: function () {
                          if (
                            state.test &&
                            !state.test.finished &&
                            !window.confirm("Discard the unfinished test and start this one?")
                          )
                            return;
                          start(missed, "Missed questions retry");
                        },
                      },
                      "Retry these questions",
                    ),
                  ]
                : h("p", null, "Every question correct."),
            ),
          );
        }),
      ),
    );
    out.push(
      h(
        "button",
        {
          type: "button",
          class: "btn ghost mt",
          onclick: function () {
            if (window.confirm("Remove all saved results from this device?")) {
              state.results = [];
              write(RESULTS_KEY, null);
              set({});
            }
          },
        },
        "Clear saved results",
      ),
    );
    return out;
  }

  function render() {
    var tabs = [
      ["review", "Review"],
      ["practice", "Practice test"],
      ["history", "Saved results"],
    ];
    var body =
      state.tab === "review"
        ? reviewView()
        : state.tab === "history"
          ? historyView()
          : !state.test
            ? setupView()
            : state.test.finished
              ? resultView()
              : testView();
    app.replaceChildren(
      h(
        "div",
        { class: "head" },
        h(
          "div",
          null,
          h("div", { class: "eyebrow" }, "FIRST SEMESTER"),
          h("h1", null, B.title),
          h("p", { class: "muted" }, B.subtitle),
        ),
        h(
          "a",
          {
            class: "btn outline",
            href: B.sheet,
            target: "_blank",
            rel: "noopener",
          },
          "Original review sheet ↗",
        ),
      ),
      h(
        "div",
        { class: "callout" },
        h("strong", null, B.id === "biology" ? "Ecology is the priority. " : "New numbers, same skills. "),
        B.id === "biology" ? "The teacher’s sheet says at least 30 exam questions come from this section." : "All 45 problems follow the teacher’s review, with different numbers to practice the method rather than memorize answers.",
      ),
      h(
        "div",
        { class: "tabs", role: "tablist", "aria-label": B.title + " sections" },
        tabs.map(function (t) {
          return h(
            "button",
            {
              type: "button",
              class: "tab",
              role: "tab",
              id: "tab-" + t[0],
              "aria-selected": String(state.tab === t[0]),
              onclick: function () {
                set({ tab: t[0] }, "#tab-" + t[0]);
              },
            },
            t[1],
          );
        }),
      ),
      h("div", { role: "tabpanel", "aria-labelledby": "tab-" + state.tab }, body),
    );
  }

  render();
})();
