// --- D-DAY ENGINE & HELPERS ---
function calculateDday(dueDateStr, dueTimeStr, isCompleted) {
  if (isCompleted) {
    return { text: "완료", class: "completed", urgency: "completed", urgencyText: "완료" };
  }
  
  const now = new Date();
  const timeStr = dueTimeStr || "23:59";
  const [hours, minutes] = timeStr.split(":").map(Number);
  const due = new Date(dueDateStr);
  due.setHours(hours, minutes, 0, 0);

  const diffMs = due - now;
  
  if (diffMs < 0) {
    return { text: "마감 지남", class: "overdue", urgency: "overdue", urgencyText: "마감 지남" };
  }

  // Pure date difference (ignoring hours to get exact calendar days)
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const diffDays = Math.round((dueMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    // Due today - check hours/minutes remaining
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours > 0) {
      return { 
        text: `${diffHours}시간 남음`, 
        class: "today", 
        urgency: "today", 
        urgencyText: "오늘 마감" 
      };
    } else {
      const diffMin = Math.floor(diffMs / (1000 * 60));
      if (diffMin > 0) {
        return { 
          text: `${diffMin}분 남음`, 
          class: "today", 
          urgency: "today", 
          urgencyText: "오늘 마감" 
        };
      } else {
        return { 
          text: "오늘 마감", 
          class: "today", 
          urgency: "today", 
          urgencyText: "오늘 마감" 
        };
      }
    }
  } else if (diffDays === 1) {
    return { text: "D-1", class: "urgent", urgency: "urgent", urgencyText: "주의 (마감 임박)" };
  } else if (diffDays <= 3) {
    return { text: `D-${diffDays}`, class: "urgent", urgency: "urgent", urgencyText: "주의 (마감 임박)" };
  } else if (diffDays <= 7) {
    return { text: `D-${diffDays}`, class: "normal", urgency: "urgent", urgencyText: "마감 임박" };
  } else {
    return { text: `D-${diffDays}`, class: "normal", urgency: "normal", urgencyText: `${diffDays}일 남음` };
  }
}

// --- MAIN APP STATE ---
class UniPlannerStore {
  constructor() {
    this.courses = [];
    this.schedules = [];
    this.settings = {
      theme: "light",
      viewMode: "card",
      sortOrder: "due-asc",
      filters: {
        type: "",
        courseId: "",
        status: "",
        importance: "",
        search: ""
      }
    };
    
    this.loadState();
  }

  loadState() {
    try {
      this.courses = JSON.parse(localStorage.getItem("uni_courses")) || [];
      this.schedules = JSON.parse(localStorage.getItem("uni_schedules")) || [];
      
      const savedSettings = localStorage.getItem("uni_settings");
      if (savedSettings) {
        this.settings = { ...this.settings, ...JSON.parse(savedSettings) };
      }
    } catch (e) {
      showToast("저장된 데이터를 정상적으로 불러오지 못했습니다.", "danger");
      console.error("Storage corrupted:", e);
    }
  }

  save() {
    try {
      localStorage.setItem("uni_courses", JSON.stringify(this.courses));
      localStorage.setItem("uni_schedules", JSON.stringify(this.schedules));
      localStorage.setItem("uni_settings", JSON.stringify(this.settings));
    } catch (e) {
      showToast("브라우저 저장 공간이 부족하여 일정을 저장하지 못했습니다.", "danger");
      console.error("Storage save failed:", e);
    }
  }

  resetAll() {
    this.courses = [];
    this.schedules = [];
    this.settings = {
      theme: "light",
      viewMode: "card",
      sortOrder: "due-asc",
      filters: { type: "", courseId: "", status: "", importance: "", search: "" }
    };
    this.save();
  }

  // --- COURSE ACTIONS ---
  addCourse(courseData) {
    const id = "course-" + Date.now();
    const newCourse = {
      id,
      ...courseData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.courses.push(newCourse);
    this.save();
    return newCourse;
  }

  updateCourse(id, courseData) {
    const idx = this.courses.findIndex(c => c.id === id);
    if (idx !== -1) {
      this.courses[idx] = {
        ...this.courses[idx],
        ...courseData,
        updatedAt: new Date().toISOString()
      };
      this.save();
      return true;
    }
    return false;
  }

  deleteCourse(id, deleteSchedulesOption = "keep") {
    // deleteSchedulesOption: "keep" (keep schedules but clear course association) or "delete" (delete linked schedules)
    this.courses = this.courses.filter(c => c.id !== id);
    
    if (deleteSchedulesOption === "delete") {
      this.schedules = this.schedules.filter(s => s.courseId !== id);
    } else {
      // Disassociate
      this.schedules = this.schedules.map(s => {
        if (s.courseId === id) {
          return { ...s, courseId: "", updatedAt: new Date().toISOString() };
        }
        return s;
      });
    }
    
    this.save();
  }

  // --- SCHEDULE ACTIONS ---
  addSchedule(scheduleData) {
    const id = "sched-" + Date.now();
    const newSched = {
      id,
      ...scheduleData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: scheduleData.status === "완료" ? new Date().toISOString() : null,
      previousStatus: scheduleData.status !== "완료" ? scheduleData.status : "시작 전"
    };
    this.schedules.push(newSched);
    this.save();
    return newSched;
  }

  updateSchedule(id, scheduleData) {
    const idx = this.schedules.findIndex(s => s.id === id);
    if (idx !== -1) {
      const prev = this.schedules[idx];
      let completedAt = prev.completedAt;
      let previousStatus = prev.previousStatus;

      // Handle complete timestamp transitions
      if (scheduleData.status === "완료" && prev.status !== "완료") {
        completedAt = new Date().toISOString();
        previousStatus = prev.status;
      } else if (scheduleData.status !== "완료" && prev.status === "완료") {
        completedAt = null;
        previousStatus = scheduleData.status;
      } else if (scheduleData.status !== "완료") {
        previousStatus = scheduleData.status;
      }

      this.schedules[idx] = {
        ...prev,
        ...scheduleData,
        completedAt,
        previousStatus,
        updatedAt: new Date().toISOString()
      };
      this.save();
      return true;
    }
    return false;
  }

  toggleScheduleCompletion(id) {
    const idx = this.schedules.findIndex(s => s.id === id);
    if (idx !== -1) {
      const sched = this.schedules[idx];
      if (sched.status === "완료") {
        // Revert to previous status (default In Progress if none)
        sched.status = sched.previousStatus || "진행 중";
        sched.completedAt = null;
      } else {
        sched.previousStatus = sched.status;
        sched.status = "완료";
        sched.completedAt = new Date().toISOString();
      }
      sched.updatedAt = new Date().toISOString();
      this.save();
      return sched;
    }
    return null;
  }

  deleteSchedule(id) {
    this.schedules = this.schedules.filter(s => s.id !== id);
    this.save();
  }

  bulkDeleteCompleted() {
    this.schedules = this.schedules.filter(s => s.status !== "완료");
    this.save();
  }
}

const store = new UniPlannerStore();

// --- FLOATING TOAST FEEDBACK ---
function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  
  let icon = "fa-circle-check";
  if (type === "danger") icon = "fa-circle-exclamation";
  if (type === "warning") icon = "fa-triangle-exclamation";

  toast.innerHTML = `
    <i class="fa-solid ${icon}"></i>
    <span>${message}</span>
  `;
  container.appendChild(toast);

  // Trigger auto removal
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3000);
}

// --- MODALS ACTIONS ---
function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove("hidden");
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add("hidden");
  }
}

// Check dirty state when closing modals
function handleModalCancel(modalId, isDirty, closeCallback) {
  if (isDirty) {
    if (confirm("수정 중인 내용이 저장되지 않습니다. 닫으시겠습니까?")) {
      closeCallback();
    }
  } else {
    closeCallback();
  }
}

// --- VIEW RENDERING ENGINE ---
function renderApp() {
  renderTheme();
  renderDashboard();
  renderCourses();
  renderCourseDropdowns();
  renderSchedulesList();
}

// Theme management
function renderTheme() {
  const html = document.documentElement;
  const toggleBtn = document.getElementById("theme-toggle-btn");
  html.setAttribute("data-theme", store.settings.theme);
  
  if (store.settings.theme === "dark") {
    toggleBtn.innerHTML = '<i class="fas fa-sun"></i>';
    toggleBtn.title = "라이트 모드로 변경";
  } else {
    toggleBtn.innerHTML = '<i class="fas fa-moon"></i>';
    toggleBtn.title = "다크 모드로 변경";
  }
}

// Dashboard statistics & lists
function renderDashboard() {
  const now = new Date();
  
  let totalCount = store.schedules.length;
  let notStarted = 0;
  let inProgress = 0;
  let completed = 0;
  let urgent = 0; // due in <= 7 days, uncompleted
  let overdue = 0; // due passed, uncompleted

  const uncompletedSchedules = [];

  store.schedules.forEach(s => {
    if (s.status === "완료") {
      completed++;
    } else {
      if (s.status === "시작 전") notStarted++;
      if (s.status === "진행 중") inProgress++;
      
      // Calculate D-day countdown parameters
      const dday = calculateDday(s.dueDate, s.dueTime, false);
      if (dday.urgency === "overdue") {
        overdue++;
      } else if (dday.urgency === "urgent" || dday.class === "today" || dday.class === "urgent") {
        urgent++;
      }
      uncompletedSchedules.push(s);
    }
  });

  // Load counter badges in dashboard
  document.getElementById("stat-total").textContent = totalCount;
  document.getElementById("stat-not-started").textContent = notStarted;
  document.getElementById("stat-in-progress").textContent = inProgress;
  document.getElementById("stat-completed").textContent = completed;
  document.getElementById("stat-urgent").textContent = urgent;
  document.getElementById("stat-overdue").textContent = overdue;

  // Toggle Bulk Delete Completed Button visibility
  const bulkBtn = document.getElementById("bulk-delete-completed-btn");
  if (completed > 0) {
    bulkBtn.classList.remove("hidden");
  } else {
    bulkBtn.classList.add("hidden");
  }

  // --- Sub-Dashboard: Closest uncompleted item ---
  const nearestBox = document.getElementById("nearest-deadline-box");
  
  if (uncompletedSchedules.length === 0) {
    nearestBox.innerHTML = `
      <div class="empty-state">
        <i class="far fa-circle-check text-green" style="font-size: 2.25rem; margin-bottom: 0.5rem; display: block;"></i>
        <p>예정된 일정이 없습니다.</p>
      </div>
    `;
  } else {
    // Sort uncompleted by due date/time ascending
    uncompletedSchedules.sort((a, b) => {
      const aTime = a.dueTime || "23:59";
      const bTime = b.dueTime || "23:59";
      const aDue = new Date(`${a.dueDate}T${aTime}`);
      const bDue = new Date(`${b.dueDate}T${bTime}`);
      return aDue - bDue;
    });

    const nearest = uncompletedSchedules[0];
    const ddayInfo = calculateDday(nearest.dueDate, nearest.dueTime, false);
    const course = store.courses.find(c => c.id === nearest.courseId);
    const courseColorClass = course ? `bg-${course.color}` : "bg-unassigned";
    const courseName = course ? course.name : "과목 미지정";
    
    nearestBox.innerHTML = `
      <div class="schedule-card border-${course ? course.color : 'unassigned'}" data-id="${nearest.id}" style="width: 100%; min-height: auto; cursor: pointer; box-shadow: none;">
        <div class="card-header-row">
          <div class="card-tags">
            <span class="badge ${courseColorClass}">${courseName}</span>
            <span class="badge badge-type">${nearest.type}</span>
          </div>
          <span class="dday-badge ${ddayInfo.class}">${ddayInfo.text}</span>
        </div>
        <div class="card-title" style="margin-bottom: 0.5rem;">${escapeHtml(nearest.title)}</div>
        <div class="card-deadline-row" style="margin-bottom: 0;">
          <i class="far fa-clock"></i>
          <span>${nearest.dueDate} ${nearest.dueTime || "23:59"}</span>
          <span class="badge" style="background: var(--border-color); font-weight: 500;">중요도: ${nearest.importance}</span>
        </div>
      </div>
    `;
    
    // Add click handler to open details
    nearestBox.firstElementChild.addEventListener("click", () => {
      openDetailModal(nearest.id);
    });
  }

  // --- Sub-Dashboard: This Week's Outlook (uncompleted, due in <= 7 days) ---
  const weeklyBox = document.getElementById("weekly-schedules-list");
  const weeklyItems = uncompletedSchedules.filter(s => {
    const dday = calculateDday(s.dueDate, s.dueTime, false);
    return dday.urgency === "urgent" || dday.class === "today" || dday.class === "urgent";
  });

  if (weeklyItems.length === 0) {
    weeklyBox.innerHTML = `
      <div class="empty-state">
        <i class="far fa-calendar-check text-light" style="font-size: 2.25rem; margin-bottom: 0.5rem; display: block;"></i>
        <p>이번 주에 마감되는 일정이 없습니다.</p>
      </div>
    `;
  } else {
    // Sort weekly items
    weeklyItems.sort((a, b) => {
      const aTime = a.dueTime || "23:59";
      const bTime = b.dueTime || "23:59";
      const aDue = new Date(`${a.dueDate}T${aTime}`);
      const bDue = new Date(`${b.dueDate}T${bTime}`);
      return aDue - bDue;
    });

    weeklyBox.innerHTML = weeklyItems.map(s => {
      const ddayInfo = calculateDday(s.dueDate, s.dueTime, false);
      const course = store.courses.find(c => c.id === s.courseId);
      const courseColorClass = course ? `bg-${course.color}` : "bg-unassigned";
      const courseName = course ? course.name : "과목 미지정";
      
      return `
        <div class="list-item-mini" style="cursor: pointer;" onclick="openDetailModal('${s.id}')">
          <div class="list-item-mini-title">${escapeHtml(s.title)}</div>
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <span class="badge ${courseColorClass}" style="font-size: 0.6rem; padding: 0.1rem 0.35rem;">${courseName}</span>
            <span class="dday-badge ${ddayInfo.class}" style="font-size: 0.6rem; padding: 0.1rem 0.35rem;">${ddayInfo.text}</span>
          </div>
        </div>
      `;
    }).join("");
  }
}

// Render courses in sidebar
function renderCourses() {
  const list = document.getElementById("sidebar-courses-list");
  if (!list) return;

  if (store.courses.length === 0) {
    list.innerHTML = `
      <div class="empty-state" style="padding: 1rem 0.5rem; font-size: 0.75rem;">
        등록된 과목이 없습니다.
      </div>
    `;
    return;
  }

  // Count active incomplete schedules under each course
  const counts = {};
  store.schedules.forEach(s => {
    if (s.status !== "완료" && s.courseId) {
      counts[s.courseId] = (counts[s.courseId] || 0) + 1;
    }
  });

  list.innerHTML = store.courses.map(c => {
    const count = counts[c.id] || 0;
    const isActive = store.settings.filters.courseId === c.id ? "active" : "";
    
    return `
      <div class="course-item ${isActive}" data-id="${c.id}">
        <div class="course-item-main">
          <span class="course-color-indicator" style="background-color: var(--color-${c.color});"></span>
          <span class="course-name-text" title="${escapeHtml(c.name)}">${escapeHtml(c.name)}</span>
          ${count > 0 ? `<span class="course-item-count">${count}</span>` : ""}
        </div>
        <div class="course-actions">
          <button class="course-action-btn edit-course-btn" data-id="${c.id}" title="과목 정보 수정">
            <i class="far fa-edit"></i>
          </button>
          <button class="course-action-btn delete delete-course-btn" data-id="${c.id}" title="과목 삭제">
            <i class="far fa-trash-can"></i>
          </button>
        </div>
      </div>
    `;
  }).join("");

  // Attach event click behaviors to course list items
  document.querySelectorAll(".course-item").forEach(item => {
    item.addEventListener("click", (e) => {
      // Avoid action triggers if clicking modification buttons
      if (e.target.closest(".course-action-btn")) return;
      
      const id = item.getAttribute("data-id");
      if (store.settings.filters.courseId === id) {
        store.settings.filters.courseId = ""; // Toggle deselect
      } else {
        store.settings.filters.courseId = id;
      }
      
      store.save();
      // Sync dropdown select filter element
      document.getElementById("filter-course").value = store.settings.filters.courseId;
      renderApp();
    });
  });

  // Edit course click handlers
  document.querySelectorAll(".edit-course-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-id");
      openCourseFormModal(id);
    });
  });

  // Delete course click handlers
  document.querySelectorAll(".delete-course-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-id");
      handleCourseDeletionFlow(id);
    });
  });
}

// Course selection dropdown list synced
function renderCourseDropdowns() {
  const filterDropdown = document.getElementById("filter-course");
  const formDropdown = document.getElementById("sched-course-input");
  
  if (!filterDropdown || !formDropdown) return;

  // Preserve selected values
  const filterSelected = store.settings.filters.courseId;
  const formSelected = formDropdown.value;

  const coursesOptionsHtml = store.courses.map(c => 
    `<option value="${c.id}">${escapeHtml(c.name)}</option>`
  ).join("");

  filterDropdown.innerHTML = `
    <option value="">전체 과목</option>
    <option value="unassigned" ${filterSelected === "unassigned" ? "selected" : ""}>과목 미지정</option>
    ${store.courses.map(c => `<option value="${c.id}" ${filterSelected === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
  `;

  formDropdown.innerHTML = `
    <option value="">과목 선택 안 함 (과목 미지정)</option>
    ${store.courses.map(c => `<option value="${c.id}" ${formSelected === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}
    <option value="NEW_COURSE">+ 새 과목 추가...</option>
  `;
}

// Render dynamic schedule workspace (Cards view vs Lists view)
function renderSchedulesList() {
  const container = document.getElementById("schedule-workspace-items");
  if (!container) return;

  // Filter schedules
  let filtered = store.schedules.filter(s => {
    // Keyword Search (Matches: title, course name, memo)
    if (store.settings.filters.search) {
      const q = store.settings.filters.search.toLowerCase();
      const titleMatch = s.title.toLowerCase().includes(q);
      const memoMatch = s.memo && s.memo.toLowerCase().includes(q);
      
      let courseMatch = false;
      if (s.courseId) {
        const c = store.courses.find(course => course.id === s.courseId);
        if (c && c.name.toLowerCase().includes(q)) {
          courseMatch = true;
        }
      } else {
        if ("과목 미지정".includes(q)) {
          courseMatch = true;
        }
      }

      if (!titleMatch && !memoMatch && !courseMatch) return false;
    }

    // Schedule Type
    if (store.settings.filters.type && s.type !== store.settings.filters.type) return false;

    // Course ID
    if (store.settings.filters.courseId) {
      if (store.settings.filters.courseId === "unassigned") {
        if (s.courseId) return false;
      } else {
        if (s.courseId !== store.settings.filters.courseId) return false;
      }
    }

    // Importance
    if (store.settings.filters.importance && s.importance !== store.settings.filters.importance) return false;

    // Status / Overdue
    if (store.settings.filters.status) {
      if (store.settings.filters.status === "overdue") {
        if (s.status === "완료") return false;
        const dday = calculateDday(s.dueDate, s.dueTime, false);
        if (dday.urgency !== "overdue") return false;
      } else {
        if (s.status !== store.settings.filters.status) return false;
      }
    }

    return true;
  });

  // Update total filtered count badge
  document.getElementById("filtered-count").textContent = filtered.length;

  if (filtered.length === 0) {
    if (store.schedules.length === 0) {
      // Clean launch empty state
      container.innerHTML = `
        <div class="empty-state" style="padding: 4rem 1.5rem;">
          <i class="fa-regular fa-calendar-plus text-light" style="font-size: 3.5rem; margin-bottom: 1.25rem; display: block;"></i>
          <h3 style="font-size: 1.15rem; margin-bottom: 0.5rem;">아직 등록된 일정이 없습니다.</h3>
          <p style="font-size: 0.875rem; margin-bottom: 1.5rem; color: var(--text-muted);">새 일정 추가 버튼을 눌러 과제나 시험 일정을 등록해보세요.</p>
          <button id="first-schedule-add-btn" class="btn btn-primary">첫 일정 추가하기</button>
        </div>
      `;
      const btn = document.getElementById("first-schedule-add-btn");
      if (btn) {
        btn.addEventListener("click", () => openScheduleFormModal());
      }
    } else {
      // Filter result empty state
      container.innerHTML = `
        <div class="empty-state" style="padding: 4rem 1.5rem;">
          <i class="fa-solid fa-ban text-light" style="font-size: 3rem; margin-bottom: 1rem; display: block;"></i>
          <h3 style="font-size: 1rem; margin-bottom: 0.5rem;">검색 조건에 맞는 일정이 없습니다.</h3>
          <button id="reset-empty-filters-btn" class="btn btn-secondary btn-sm" style="margin-top: 0.5rem;">검색어 초기화</button>
        </div>
      `;
      const btn = document.getElementById("reset-empty-filters-btn");
      if (btn) {
        btn.addEventListener("click", () => {
          resetFilters();
        });
      }
    }
    return;
  }

  // --- SORT DATA ---
  // Default Sorting: "완료되지 않은 일정 -> 마감 날짜가 가까운 일정 -> 마감 시간 빠른 순 -> 완료된 일정"
  // User Selected Sorts are mapped keeping incomplete items first, then completed items below.
  
  const uncompleted = filtered.filter(s => s.status !== "완료");
  const completed = filtered.filter(s => s.status === "완료");

  const sortFn = (a, b) => {
    const aTime = a.dueTime || "23:59";
    const bTime = b.dueTime || "23:59";
    const aDue = new Date(`${a.dueDate}T${aTime}`);
    const bDue = new Date(`${b.dueDate}T${bTime}`);
    
    switch (store.settings.sortOrder) {
      case "due-asc":
        return aDue - bDue;
      case "due-desc":
        return bDue - aDue;
      case "importance-desc": {
        const order = { "높음": 3, "보통": 2, "낮음": 1 };
        return order[b.importance] - order[a.importance];
      }
      case "created-desc":
        return new Date(b.createdAt) - new Date(a.createdAt);
      case "created-asc":
        return new Date(a.createdAt) - new Date(b.createdAt);
      case "course-asc": {
        const cA = store.courses.find(c => c.id === a.courseId);
        const cB = store.courses.find(c => c.id === b.courseId);
        const nameA = cA ? cA.name : "과목 미지정";
        const nameB = cB ? cB.name : "과목 미지정";
        return nameA.localeCompare(nameB, "ko");
      }
      default:
        return aDue - bDue;
    }
  };

  uncompleted.sort(sortFn);
  completed.sort(sortFn);

  const sortedList = [...uncompleted, ...completed];

  // Render view layout based on settings.viewMode
  if (store.settings.viewMode === "card") {
    renderCardView(container, sortedList);
  } else {
    renderListView(container, sortedList);
  }
}

// RENDER: CARD VIEW
function renderCardView(container, list) {
  let cardsHtml = list.map(s => {
    const course = store.courses.find(c => c.id === s.courseId);
    const courseClass = course ? `border-${course.color}` : "border-unassigned";
    const courseBadgeClass = course ? `bg-${course.color}` : "bg-unassigned";
    const courseName = course ? course.name : "과목 미지정";
    
    const isCompleted = s.status === "완료";
    const ddayInfo = calculateDday(s.dueDate, s.dueTime, isCompleted);
    
    // Memo line limits preview text
    const memoPreview = s.memo ? escapeHtml(s.memo) : "";
    
    // Importance star symbols
    let starsHtml = "";
    if (s.importance === "높음") {
      starsHtml = '<span class="star-fill"><i class="fas fa-star"></i><i class="fas fa-star"></i><i class="fas fa-star"></i></span>';
    } else if (s.importance === "보통") {
      starsHtml = '<span class="star-fill"><i class="fas fa-star"></i><i class="fas fa-star"></i></span><i class="far fa-star"></i>';
    } else {
      starsHtml = '<span class="star-fill"><i class="fas fa-star"></i></span><i class="far fa-star"></i><i class="far fa-star"></i>';
    }

    return `
      <div class="schedule-card ${courseClass} ${isCompleted ? 'completed' : ''}" data-id="${s.id}">
        <div class="card-header-row">
          <div class="card-tags">
            <span class="badge ${courseBadgeClass}">${courseName}</span>
            <span class="badge badge-type">${s.type}</span>
          </div>
          <button class="quick-check-btn" data-id="${s.id}" title="${isCompleted ? '시작 전으로 변경' : '완료 처리'}">
            <i class="${isCompleted ? 'fas fa-circle-check' : 'far fa-circle'}"></i>
          </button>
        </div>
        
        <div class="card-title">${escapeHtml(s.title)}</div>
        
        <div class="card-deadline-row">
          <i class="far fa-calendar-check"></i>
          <span>${s.dueDate} ${s.dueTime || "23:59"}</span>
          <span class="dday-badge ${ddayInfo.class}">${ddayInfo.text}</span>
        </div>

        <div class="card-memo-preview">${memoPreview}</div>

        <div class="card-footer">
          <div class="importance-stars" title="중요도: ${s.importance}">
            ${starsHtml}
          </div>
          <div class="card-actions">
            <button class="card-action-btn edit-sched-btn" data-id="${s.id}" title="일정 수정">
              <i class="far fa-pen-to-square"></i>
            </button>
            <button class="card-action-btn delete delete-sched-btn" data-id="${s.id}" title="일정 삭제">
              <i class="far fa-trash-can"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `<div class="schedule-grid">${cardsHtml}</div>`;
  attachScheduleEventHandlers();
}

// RENDER: LIST VIEW
function renderListView(container, list) {
  let rowsHtml = list.map(s => {
    const course = store.courses.find(c => c.id === s.courseId);
    const courseBadgeClass = course ? `bg-${course.color}` : "bg-unassigned";
    const courseName = course ? course.name : "과목 미지정";
    
    const isCompleted = s.status === "완료";
    const ddayInfo = calculateDday(s.dueDate, s.dueTime, isCompleted);
    
    return `
      <tr class="schedule-list-row ${isCompleted ? 'completed' : ''}" data-id="${s.id}">
        <td style="width: 40px; text-align: center;">
          <button class="quick-check-btn" data-id="${s.id}" style="font-size: 1rem;" title="${isCompleted ? '시작 전으로 변경' : '완료 처리'}">
            <i class="${isCompleted ? 'fas fa-circle-check' : 'far fa-circle'}"></i>
          </button>
        </td>
        <td class="list-title-cell">${escapeHtml(s.title)}</td>
        <td>
          <span class="badge ${courseBadgeClass}">${courseName}</span>
        </td>
        <td>
          <span class="badge badge-type">${s.type}</span>
        </td>
        <td>${s.dueDate} ${s.dueTime || "23:59"}</td>
        <td>
          <span class="dday-badge ${ddayInfo.class}">${ddayInfo.text}</span>
        </td>
        <td style="font-weight: 500;">${s.importance}</td>
        <td>
          <span class="badge" style="background: var(--bg-input); color: var(--text-secondary);">${s.status}</span>
        </td>
        <td style="width: 90px; text-align: right;" onclick="event.stopPropagation();">
          <div class="card-actions" style="justify-content: flex-end;">
            <button class="card-action-btn edit-sched-btn" data-id="${s.id}" title="일정 수정">
              <i class="far fa-pen-to-square"></i>
            </button>
            <button class="card-action-btn delete delete-sched-btn" data-id="${s.id}" title="일정 삭제">
              <i class="far fa-trash-can"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  container.innerHTML = `
    <div style="overflow-x: auto;">
      <table class="schedule-list-container">
        <thead class="schedule-list-header">
          <tr>
            <th style="width: 40px;"></th>
            <th>일정 제목</th>
            <th>과목</th>
            <th>유형</th>
            <th>마감 기한</th>
            <th>D-Day</th>
            <th>중요도</th>
            <th>상태</th>
            <th style="width: 90px; text-align: right;">관리</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  attachScheduleEventHandlers();
}

function attachScheduleEventHandlers() {
  // Quick complete buttons
  document.querySelectorAll(".quick-check-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-id");
      const updated = store.toggleScheduleCompletion(id);
      if (updated) {
        showToast(
          updated.status === "완료" ? "일정을 완료 처리했습니다." : "일정을 미완료 처리했습니다.", 
          "success"
        );
        renderApp();
      }
    });
  });

  // Edit schedule buttons
  document.querySelectorAll(".edit-sched-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-id");
      openScheduleFormModal(id);
    });
  });

  // Delete schedule buttons
  document.querySelectorAll(".delete-sched-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const id = btn.getAttribute("data-id");
      handleScheduleDeletion(id);
    });
  });

  // Card or row clicks open details modal
  const selector = store.settings.viewMode === "card" ? ".schedule-card" : ".schedule-list-row";
  document.querySelectorAll(selector).forEach(el => {
    el.addEventListener("click", (e) => {
      // Ignore click inside quick completion check or actions list
      if (e.target.closest(".quick-check-btn") || e.target.closest(".card-actions")) return;
      
      const id = el.getAttribute("data-id");
      openDetailModal(id);
    });
  });
}

// --- MODAL SUB-FLOWS: COURSE ADD/EDIT ---
let originalCourseFormData = null;

function getCourseFormData() {
  const selectedColorInput = document.querySelector('input[name="course-color"]:checked');
  return {
    name: document.getElementById("course-name-input").value.trim(),
    professor: document.getElementById("course-professor-input").value.trim(),
    days: document.getElementById("course-days-input").value.trim(),
    time: document.getElementById("course-time-input").value.trim(),
    room: document.getElementById("course-room-input").value.trim(),
    color: selectedColorInput ? selectedColorInput.value : "navy"
  };
}

function openCourseFormModal(courseId = null) {
  const isEdit = !!courseId;
  const modalTitle = document.getElementById("course-modal-title");
  const idField = document.getElementById("course-id-field");
  
  // Clean validation errors
  document.getElementById("err-course-name").textContent = "";
  document.getElementById("course-name-input").classList.remove("invalid");

  if (isEdit) {
    const course = store.courses.find(c => c.id === courseId);
    if (!course) return;

    modalTitle.textContent = "과목 정보 수정";
    idField.value = course.id;
    document.getElementById("course-name-input").value = course.name;
    document.getElementById("course-professor-input").value = course.professor || "";
    document.getElementById("course-days-input").value = course.days || "";
    document.getElementById("course-time-input").value = course.time || "";
    document.getElementById("course-room-input").value = course.room || "";
    
    const radioColor = document.querySelector(`input[name="course-color"][value="${course.color}"]`);
    if (radioColor) radioColor.checked = true;
  } else {
    modalTitle.textContent = "새 과목 등록";
    idField.value = "";
    document.getElementById("course-form").reset();
    document.querySelector('input[name="course-color"][value="navy"]').checked = true;
  }

  originalCourseFormData = JSON.stringify(getCourseFormData());
  openModal("course-modal");
  document.getElementById("course-name-input").focus();
}

function handleCourseFormSubmit(e) {
  e.preventDefault();
  
  const id = document.getElementById("course-id-field").value;
  const nameVal = document.getElementById("course-name-input").value.trim();
  const professorVal = document.getElementById("course-professor-input").value.trim();
  const daysVal = document.getElementById("course-days-input").value.trim();
  const timeVal = document.getElementById("course-time-input").value.trim();
  const roomVal = document.getElementById("course-room-input").value.trim();
  const colorInput = document.querySelector('input[name="course-color"]:checked');
  const colorVal = colorInput ? colorInput.value : "navy";

  // Validate Name Empty
  if (!nameVal) {
    document.getElementById("err-course-name").textContent = "과목명을 입력해주세요.";
    document.getElementById("course-name-input").classList.add("invalid");
    return;
  } else {
    document.getElementById("err-course-name").textContent = "";
    document.getElementById("course-name-input").classList.remove("invalid");
  }

  // Duplicate Check
  const hasDuplicate = store.courses.some(c => c.name.toLowerCase() === nameVal.toLowerCase() && c.id !== id);
  if (hasDuplicate) {
    if (!confirm("같은 이름의 과목이 이미 등록되어 있습니다. 그대로 저장하시겠습니까?")) {
      return;
    }
  }

  // Disable button to prevent double-clicks
  const saveBtn = document.getElementById("save-course-btn");
  saveBtn.disabled = true;

  const payload = {
    name: nameVal,
    professor: professorVal,
    days: daysVal,
    time: timeVal,
    room: roomVal,
    color: colorVal
  };

  if (id) {
    store.updateCourse(id, payload);
    showToast("과목 정보가 수정되었습니다.", "success");
  } else {
    store.addCourse(payload);
    showToast("과목이 추가되었습니다.", "success");
  }

  saveBtn.disabled = false;
  closeModal("course-modal");
  renderApp();
}

function handleCourseDeletionFlow(courseId) {
  const course = store.courses.find(c => c.id === courseId);
  if (!course) return;

  const linkedSchedules = store.schedules.filter(s => s.courseId === courseId);
  
  if (linkedSchedules.length === 0) {
    // Basic Confirm
    if (confirm("이 과목을 삭제하시겠습니까?")) {
      store.deleteCourse(courseId);
      showToast("과목이 삭제되었습니다.", "success");
      renderApp();
    }
  } else {
    // Warning with options
    const msg = `이 과목에 등록된 일정이 있습니다. 과목을 삭제하면 연결된 일정의 과목 정보가 없어집니다.\n\n` +
                ` 확인: 과목만 삭제하고 일정은 '과목 미지정'으로 유지하려면 '확인'을 누르세요.\n` +
                ` 취소: 과목과 연결된 모든 일정을 일괄 삭제하려면 '취소'를 누르세요.\n` +
                ` (돌아가려면 브라우저 경고창 외부를 누르거나 이 창을 닫아주세요)`;
    
    // We can use a custom modal for this choice, or standard choices.
    // Let's implement it using a browser dialog option.
    const customPrompt = confirm(`이 과목에 등록된 일정이 있습니다. 과목을 삭제하면 연결된 일정의 과목 정보가 없어집니다.\n\n[확인]을 누르면 과목만 삭제합니다. (일정은 보존)\n[취소]를 누르면 과목과 연결된 일정도 모두 삭제합니다.\n\n(취소하려면 창을 닫거나 취소를 계속 유도하세요)`);
    
    if (customPrompt === true) {
      // Overwrite option: Delete course only, keep schedules
      store.deleteCourse(courseId, "keep");
      showToast("과목만 삭제되었습니다 (일정 유지).", "success");
      renderApp();
    } else {
      // Overwrite option: Delete course and schedules?
      // Let's make sure they actually wanted to delete schedules or cancel.
      // Ask once more to avoid accidental batch wipes.
      if (confirm("과목과 연결된 모든 일정을 함께 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.")) {
        store.deleteCourse(courseId, "delete");
        showToast("과목과 연결된 모든 일정이 삭제되었습니다.", "success");
        renderApp();
      }
    }
  }
}

// --- MODAL SUB-FLOWS: SCHEDULE ADD/EDIT ---
let originalSchedFormData = null;

function getSchedFormData() {
  return {
    title: document.getElementById("sched-title-input").value.trim(),
    type: document.getElementById("sched-type-input").value,
    courseId: document.getElementById("sched-course-input").value,
    dueDate: document.getElementById("sched-date-input").value,
    dueTime: document.getElementById("sched-time-input").value,
    importance: document.getElementById("sched-importance-input").value,
    status: document.getElementById("sched-status-input").value,
    memo: document.getElementById("sched-memo-input").value.trim()
  };
}

function openScheduleFormModal(schedId = null) {
  const isEdit = !!schedId;
  const modalTitle = document.getElementById("schedule-modal-title");
  const idField = document.getElementById("sched-id-field");

  // Clean validation errors
  ["err-sched-title", "err-sched-type", "err-sched-date", "err-sched-memo"].forEach(id => {
    document.getElementById(id).textContent = "";
  });
  ["sched-title-input", "sched-type-input", "sched-date-input", "sched-memo-input"].forEach(id => {
    document.getElementById(id).classList.remove("invalid");
  });

  // Render course options dropdown
  renderCourseDropdowns();

  if (isEdit) {
    const s = store.schedules.find(item => item.id === schedId);
    if (!s) return;

    modalTitle.textContent = "일정 수정";
    idField.value = s.id;
    document.getElementById("sched-title-input").value = s.title;
    document.getElementById("sched-type-input").value = s.type;
    document.getElementById("sched-course-input").value = s.courseId || "";
    document.getElementById("sched-date-input").value = s.dueDate;
    document.getElementById("sched-time-input").value = s.dueTime || "23:59";
    document.getElementById("sched-importance-input").value = s.importance;
    document.getElementById("sched-status-input").value = s.status;
    document.getElementById("sched-memo-input").value = s.memo || "";
  } else {
    modalTitle.textContent = "새 일정 등록";
    idField.value = "";
    document.getElementById("schedule-form").reset();
    document.getElementById("sched-time-input").value = "23:59";
    document.getElementById("sched-importance-input").value = "보통";
    document.getElementById("sched-status-input").value = "시작 전";
  }

  originalSchedFormData = JSON.stringify(getSchedFormData());
  openModal("schedule-modal");
  document.getElementById("sched-title-input").focus();
}

function handleScheduleFormSubmit(e) {
  e.preventDefault();

  const id = document.getElementById("sched-id-field").value;
  const titleVal = document.getElementById("sched-title-input").value.trim();
  const typeVal = document.getElementById("sched-type-input").value;
  const courseVal = document.getElementById("sched-course-input").value;
  const dateVal = document.getElementById("sched-date-input").value;
  const timeVal = document.getElementById("sched-time-input").value;
  const impVal = document.getElementById("sched-importance-input").value;
  const statusVal = document.getElementById("sched-status-input").value;
  const memoVal = document.getElementById("sched-memo-input").value.trim();

  let isValid = true;

  // Title validation
  if (!titleVal) {
    document.getElementById("err-sched-title").textContent = "일정 제목을 입력해주세요.";
    document.getElementById("sched-title-input").classList.add("invalid");
    isValid = false;
  } else if (titleVal.length > 50) {
    document.getElementById("err-sched-title").textContent = "일정 제목은 50자 이내로 입력해주세요.";
    document.getElementById("sched-title-input").classList.add("invalid");
    isValid = false;
  } else {
    document.getElementById("err-sched-title").textContent = "";
    document.getElementById("sched-title-input").classList.remove("invalid");
  }

  // Type validation
  if (!typeVal) {
    document.getElementById("err-sched-type").textContent = "일정 유형을 선택해주세요.";
    document.getElementById("sched-type-input").classList.add("invalid");
    isValid = false;
  } else {
    document.getElementById("err-sched-type").textContent = "";
    document.getElementById("sched-type-input").classList.remove("invalid");
  }

  // Date validation
  if (!dateVal) {
    document.getElementById("err-sched-date").textContent = "마감 날짜를 선택해주세요.";
    document.getElementById("sched-date-input").classList.add("invalid");
    isValid = false;
  } else {
    document.getElementById("err-sched-date").textContent = "";
    document.getElementById("sched-date-input").classList.remove("invalid");
  }

  // Memo limits
  if (memoVal.length > 500) {
    document.getElementById("err-sched-memo").textContent = "메모는 500자 이내로 입력해주세요.";
    document.getElementById("sched-memo-input").classList.add("invalid");
    isValid = false;
  } else {
    document.getElementById("err-sched-memo").textContent = "";
    document.getElementById("sched-memo-input").classList.remove("invalid");
  }

  if (!isValid) return;

  // Past date warning checks
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const selectedDate = new Date(dateVal);
  
  if (selectedDate < todayMidnight) {
    if (!confirm("이미 지난 날짜입니다. 그대로 저장하시겠습니까?")) {
      return;
    }
  }

  // Disable submit button during action
  const saveBtn = document.getElementById("save-schedule-btn");
  saveBtn.disabled = true;

  const payload = {
    title: titleVal,
    type: typeVal,
    courseId: courseVal,
    dueDate: dateVal,
    dueTime: timeVal,
    importance: impVal,
    status: statusVal,
    memo: memoVal
  };

  if (id) {
    store.updateSchedule(id, payload);
    showToast("일정이 수정되었습니다.", "success");
  } else {
    store.addSchedule(payload);
    showToast("일정이 추가되었습니다.", "success");
  }

  saveBtn.disabled = false;
  closeModal("schedule-modal");
  renderApp();
}

function handleScheduleDeletion(id) {
  if (confirm("이 일정을 삭제하시겠습니까? 삭제한 일정은 복구할 수 없습니다.")) {
    store.deleteSchedule(id);
    showToast("일정이 삭제되었습니다.", "success");
    renderApp();
  }
}

// --- SCHEDULE DETAIL MODAL FLOW ---
let activeDetailId = null;

function openDetailModal(id) {
  const s = store.schedules.find(item => item.id === id);
  if (!s) return;

  activeDetailId = id;

  const dday = calculateDday(s.dueDate, s.dueTime, s.status === "완료");
  const course = store.courses.find(c => c.id === s.courseId);

  // Setup detail content
  document.getElementById("detail-modal-title").textContent = `${s.type} 상세 정보`;
  document.getElementById("detail-title-heading").textContent = s.title;
  
  // Set badges
  const typeBadge = document.getElementById("detail-type-badge");
  typeBadge.textContent = s.type;
  
  const courseBadge = document.getElementById("detail-course-badge");
  courseBadge.textContent = course ? course.name : "과목 미지정";
  courseBadge.className = `badge ${course ? 'bg-' + course.color : 'bg-unassigned'}`;

  const impBadge = document.getElementById("detail-importance-badge");
  impBadge.textContent = `중요도: ${s.importance}`;
  impBadge.className = `badge ${s.importance === '높음' ? 'bg-pink' : 'bg-unassigned'}`;

  // Time & countdowns
  document.getElementById("detail-due-val").textContent = `${s.dueDate} ${s.dueTime || "23:59"}`;
  
  const ddayVal = document.getElementById("detail-dday-val");
  ddayVal.textContent = dday.text;
  ddayVal.className = `val text-${dday.class === 'normal' ? 'muted' : dday.class}`;

  document.getElementById("detail-status-val").textContent = s.status;
  document.getElementById("detail-time-val").textContent = 
    `등록: ${new Date(s.createdAt).toLocaleString()} / 수정: ${new Date(s.updatedAt).toLocaleString()}`;

  // Memo
  const memoBox = document.getElementById("detail-memo-box");
  if (s.memo) {
    memoBox.textContent = s.memo;
    memoBox.style.color = "var(--text-primary)";
    memoBox.style.fontStyle = "normal";
  } else {
    memoBox.textContent = "작성된 메모가 없습니다.";
    memoBox.style.color = "var(--text-light)";
    memoBox.style.fontStyle = "italic";
  }

  // Toggle completion buttons
  const toggleBtnText = document.querySelector("#detail-toggle-status-btn span");
  const toggleBtnIcon = document.querySelector("#detail-toggle-status-btn i");
  if (s.status === "완료") {
    toggleBtnText.textContent = "미완료로 변경";
    toggleBtnIcon.className = "far fa-circle";
  } else {
    toggleBtnText.textContent = "완료로 변경";
    toggleBtnIcon.className = "far fa-check-circle";
  }

  openModal("detail-modal");
}

// --- FILTERS & SEARCH ACTIONS ---
function resetFilters() {
  store.settings.filters = {
    type: "",
    courseId: "",
    status: "",
    importance: "",
    search: ""
  };
  
  // Reset elements
  document.getElementById("search-input").value = "";
  document.getElementById("filter-type").value = "";
  document.getElementById("filter-course").value = "";
  document.getElementById("filter-status").value = "";
  document.getElementById("filter-importance").value = "";
  document.getElementById("clear-search-btn").classList.add("hidden");

  store.save();
  renderApp();
}

// --- DATA IMPORT / EXPORT ACTIONS ---

// JSON Backup download
function handleDataExport() {
  const exportPayload = {
    courses: store.courses,
    schedules: store.schedules,
    settings: store.settings,
    exportDate: new Date().toISOString()
  };

  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportPayload));
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", "my-uni-planner-backup.json");
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();

  showToast("데이터 백업 파일이 생성되었습니다.", "success");
}

// JSON Backup restoration
let pendingImportData = null;

function handleFileSelect(e) {
  const file = e.target.files[0];
  const fileLbl = document.getElementById("import-file-lbl");
  const fileErr = document.getElementById("err-import-file");
  const confirmBtn = document.getElementById("confirm-import-btn");

  if (!file) return;

  if (file.type !== "application/json" && !file.name.endsWith(".json")) {
    fileErr.textContent = "올바른 백업 파일이 아닙니다.";
    fileLbl.textContent = "여기를 클릭하거나 파일을 끌어서 업로드하세요.";
    confirmBtn.disabled = true;
    pendingImportData = null;
    return;
  }

  const reader = new FileReader();
  reader.onload = function(evt) {
    try {
      const data = JSON.parse(evt.target.result);
      // Validate schema
      if (!data.courses || !data.schedules) {
        throw new Error("Missing structure elements");
      }

      fileErr.textContent = "";
      fileLbl.innerHTML = `<i class="fas fa-file-circle-check text-green"></i> <strong>${file.name}</strong> 준비 완료`;
      confirmBtn.removeAttribute("disabled");
      pendingImportData = data;

      // Reveal choice configuration options if existing local data present
      if (store.courses.length > 0 || store.schedules.length > 0) {
        document.getElementById("import-options-group").classList.remove("hidden");
      } else {
        document.getElementById("import-options-group").classList.add("hidden");
      }
    } catch (err) {
      fileErr.textContent = "올바른 백업 파일이 아닙니다.";
      fileLbl.textContent = "여기를 클릭하거나 파일을 끌어서 업로드하세요.";
      confirmBtn.disabled = true;
      pendingImportData = null;
    }
  };
  reader.readAsText(file);
}

function handleDataImportConfirm() {
  if (!pendingImportData) return;

  const modeRadio = document.querySelector('input[name="import-mode"]:checked');
  const mode = modeRadio ? modeRadio.value : "append"; // append vs overwrite

  if (mode === "overwrite") {
    store.courses = pendingImportData.courses || [];
    store.schedules = pendingImportData.schedules || [];
    if (pendingImportData.settings) {
      store.settings = { ...store.settings, ...pendingImportData.settings };
    }
    showToast("백업 데이터로 완전히 교체 복원되었습니다.", "success");
  } else {
    // Append / Merge
    const existingCourseIds = new Set(store.courses.map(c => c.id));
    const existingSchedIds = new Set(store.schedules.map(s => s.id));

    (pendingImportData.courses || []).forEach(c => {
      if (!existingCourseIds.has(c.id)) {
        store.courses.push(c);
      }
    });

    (pendingImportData.schedules || []).forEach(s => {
      if (!existingSchedIds.has(s.id)) {
        store.schedules.push(s);
      }
    });

    showToast("백업 데이터를 추가로 성공적으로 병합했습니다.", "success");
  }

  store.save();
  closeModal("import-modal");
  renderApp();
  
  // Clean file input values
  document.getElementById("import-file-input").value = "";
  document.getElementById("import-file-lbl").textContent = "여기를 클릭하거나 파일을 끌어서 업로드하세요.";
  document.getElementById("confirm-import-btn").disabled = true;
  pendingImportData = null;
}

// --- UTILS: HTML SECURITY ENCODER ---
function escapeHtml(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
}

// --- APP INITIALIZER & ATTACH EVENTS ---
document.addEventListener("DOMContentLoaded", () => {
  // Bind UI view selections
  renderApp();

  // Dark/Light Theme toggles
  document.getElementById("theme-toggle-btn").addEventListener("click", () => {
    store.settings.theme = store.settings.theme === "dark" ? "light" : "dark";
    store.save();
    renderApp();
  });

  // view switcher toggles
  document.getElementById("view-card-btn").addEventListener("click", () => {
    store.settings.viewMode = "card";
    document.getElementById("view-card-btn").classList.add("active");
    document.getElementById("view-list-btn").classList.remove("active");
    store.save();
    renderApp();
  });

  document.getElementById("view-list-btn").addEventListener("click", () => {
    store.settings.viewMode = "list";
    document.getElementById("view-list-btn").classList.add("active");
    document.getElementById("view-card-btn").classList.remove("active");
    store.save();
    renderApp();
  });

  // Apply default view mode class selectors
  if (store.settings.viewMode === "list") {
    document.getElementById("view-list-btn").classList.add("active");
    document.getElementById("view-card-btn").classList.remove("active");
  }

  // Sorting
  const sortSelect = document.getElementById("sort-selector");
  sortSelect.value = store.settings.sortOrder;
  sortSelect.addEventListener("change", (e) => {
    store.settings.sortOrder = e.target.value;
    store.save();
    renderApp();
  });

  // Search input events (real-time, keyup)
  const searchInput = document.getElementById("search-input");
  const clearSearchBtn = document.getElementById("clear-search-btn");
  
  searchInput.value = store.settings.filters.search;
  if (searchInput.value) clearSearchBtn.classList.remove("hidden");

  searchInput.addEventListener("input", (e) => {
    store.settings.filters.search = e.target.value.trim();
    if (e.target.value) {
      clearSearchBtn.classList.remove("hidden");
    } else {
      clearSearchBtn.classList.add("hidden");
    }
    store.save();
    renderApp();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    clearSearchBtn.classList.add("hidden");
    store.settings.filters.search = "";
    store.save();
    renderApp();
  });

  // Multi-Filter Dropdown changes
  ["filter-type", "filter-course", "filter-status", "filter-importance"].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener("change", (e) => {
      const key = id.replace("filter-", "");
      store.settings.filters[key] = e.target.value;
      store.save();
      renderApp();
    });
  });

  // Reset filters click
  document.getElementById("reset-filters-btn").addEventListener("click", () => {
    resetFilters();
  });

  // Bulk cleanup completed schedules
  document.getElementById("bulk-delete-completed-btn").addEventListener("click", () => {
    if (confirm("완료한 일정 전체를 삭제하시겠습니까?")) {
      store.bulkDeleteCompleted();
      showToast("완료된 일정이 삭제되었습니다.", "success");
      renderApp();
    }
  });

  // Add Course Modal triggers
  document.getElementById("add-course-btn").addEventListener("click", () => {
    openCourseFormModal();
  });

  document.getElementById("close-course-modal-btn").addEventListener("click", () => {
    const current = JSON.stringify(getCourseFormData());
    handleModalCancel("course-modal", current !== originalCourseFormData, () => closeModal("course-modal"));
  });

  document.getElementById("cancel-course-modal-btn").addEventListener("click", () => {
    const current = JSON.stringify(getCourseFormData());
    handleModalCancel("course-modal", current !== originalCourseFormData, () => closeModal("course-modal"));
  });

  document.getElementById("course-form").addEventListener("submit", handleCourseFormSubmit);

  // Add Schedule Modal triggers
  document.getElementById("add-schedule-btn").addEventListener("click", () => {
    openScheduleFormModal();
  });

  document.getElementById("close-schedule-modal-btn").addEventListener("click", () => {
    const current = JSON.stringify(getSchedFormData());
    handleModalCancel("schedule-modal", current !== originalSchedFormData, () => closeModal("schedule-modal"));
  });

  document.getElementById("cancel-schedule-modal-btn").addEventListener("click", () => {
    const current = JSON.stringify(getSchedFormData());
    handleModalCancel("schedule-modal", current !== originalSchedFormData, () => closeModal("schedule-modal"));
  });

  document.getElementById("schedule-form").addEventListener("submit", handleScheduleFormSubmit);

  // Nested Course addition shortcut inside schedule modal dropdown
  document.getElementById("sched-course-input").addEventListener("change", (e) => {
    if (e.target.value === "NEW_COURSE") {
      // Revert selection
      e.target.value = "";
      // Open Course modal
      openCourseFormModal();
    }
  });

  // Detail Modal Actions
  document.getElementById("close-detail-modal-btn").addEventListener("click", () => closeModal("detail-modal"));
  document.getElementById("close-detail-modal-action-btn").addEventListener("click", () => closeModal("detail-modal"));
  
  // Toggle complete in detail
  document.getElementById("detail-toggle-status-btn").addEventListener("click", () => {
    if (activeDetailId) {
      const updated = store.toggleScheduleCompletion(activeDetailId);
      if (updated) {
        showToast(
          updated.status === "완료" ? "일정을 완료 처리했습니다." : "일정을 미완료 처리했습니다.", 
          "success"
        );
        closeModal("detail-modal");
        renderApp();
      }
    }
  });

  // Edit in detail
  document.getElementById("detail-edit-btn").addEventListener("click", () => {
    if (activeDetailId) {
      const targetId = activeDetailId;
      closeModal("detail-modal");
      openScheduleFormModal(targetId);
    }
  });

  // Delete in detail
  document.getElementById("detail-delete-btn").addEventListener("click", () => {
    if (activeDetailId) {
      const targetId = activeDetailId;
      if (confirm("이 일정을 삭제하시겠습니까? 삭제한 일정은 복구할 수 없습니다.")) {
        store.deleteSchedule(targetId);
        showToast("일정이 삭제되었습니다.", "success");
        closeModal("detail-modal");
        renderApp();
      }
    }
  });

  // Export back-ups trigger
  document.getElementById("export-data-btn").addEventListener("click", () => {
    handleDataExport();
  });

  // Import back-ups trigger
  document.getElementById("import-data-btn").addEventListener("click", () => {
    openModal("import-modal");
  });

  document.getElementById("close-import-modal-btn").addEventListener("click", () => {
    closeModal("import-modal");
  });

  document.getElementById("cancel-import-modal-btn").addEventListener("click", () => {
    closeModal("import-modal");
  });

  document.getElementById("import-file-input").addEventListener("change", handleFileSelect);
  document.getElementById("confirm-import-btn").addEventListener("click", handleDataImportConfirm);

  // Bulk reset system
  document.getElementById("reset-all-btn").addEventListener("click", () => {
    if (confirm("등록한 모든 과목과 일정이 삭제됩니다. 이 작업은 되돌릴 수 없습니다.\n\n정말로 전체 데이터를 초기화하시겠습니까?")) {
      store.resetAll();
      showToast("모든 데이터가 초기화되었습니다.", "danger");
      // Reset selects
      resetFilters();
    }
  });

  // Keyboard accessibility
  window.addEventListener("keydown", (e) => {
    // Escape closes modals
    if (e.key === "Escape") {
      const openModalEl = document.querySelector(".modal-backdrop:not(.hidden)");
      if (openModalEl) {
        const id = openModalEl.id;
        if (id === "course-modal") {
          const current = JSON.stringify(getCourseFormData());
          handleModalCancel("course-modal", current !== originalCourseFormData, () => closeModal("course-modal"));
        } else if (id === "schedule-modal") {
          const current = JSON.stringify(getSchedFormData());
          handleModalCancel("schedule-modal", current !== originalSchedFormData, () => closeModal("schedule-modal"));
        } else {
          closeModal(id);
        }
      }
    }
  });
});
