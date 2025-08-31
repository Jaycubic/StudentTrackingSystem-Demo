// components/NightoutTable.jsx
import React, { useEffect, useState, useRef } from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Checkbox, Button, Input, HStack,
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalBody, ModalFooter, Spinner, Text, useToast,
  VStack, Badge, Select, Flex
} from '@chakra-ui/react';
import { nightoutService } from '../services/nightoutService';
import { io } from 'socket.io-client';
import { format } from 'date-fns';

const API_WS = process.env.REACT_APP_WS_BASE || 'https://studenttracking.in:5173'; // adjust
const PAGE_LIMIT = 20;

function fmtDateShort(d) {
  if (!d) return 'N/A';
  try {
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? 'N/A' : format(dt, 'dd MMM yyyy HH:mm');
  } catch {
    return d;
  }
}

function NightoutTable() {
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selected, setSelected] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [batchFilter, setBatchFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [batches, setBatches] = useState([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ sent: 0, total: 0, results: [] });
  const toast = useToast();
  const socketRef = useRef(null);

  useEffect(() => {
    fetchPage();
  }, [page, search, batchFilter, genderFilter]);

  useEffect(() => {
    // connect socket and listen for events
    socketRef.current = io(API_WS, { transports: ['websocket'], withCredentials: true });
    socketRef.current.on('connect', () => {
      if (process.env.NODE_ENV !== 'production') console.log('Socket connected', socketRef.current.id);
    });

    socketRef.current.on('nightoutEmailProgress', (payload) => {
      setProgress(prev => {
        const newSent = prev.sent + 1; // count attempted
        const results = [...prev.results, payload];
        return { ...prev, sent: newSent, results };
      });
    });

    socketRef.current.on('nightoutEmailBatchStart', (p) => {
      setProgress({ sent: 0, total: p.total, results: [] });
    });

    socketRef.current.on('nightoutEmailBatchFinished', (p) => {
      toast({ title: 'Email batch finished', status: 'success', duration: 2000 });
      setSending(false);
      fetchPage();
    });

    return () => {
      try { socketRef.current.disconnect(); } catch (e) {}
    };
  }, []);

  async function fetchPage() {
    setLoading(true);
    try {
      const resp = await nightoutService.getLogs(page, PAGE_LIMIT, search, batchFilter, genderFilter);
      setRows(resp.data || []);
      setTotalPages(resp.totalPages || 1);
      // gather batches for frontend filter (simple unique)
      const uniq = Array.from(new Set((resp.data || []).map(r => r.batch).filter(Boolean))).sort();
      setBatches(prev => (prev.length ? prev : uniq));
    } catch (err) {
      toast({ title: 'Error loading logs', description: err.message || String(err), status: 'error' });
    } finally {
      setLoading(false);
    }
  }

  function toggleSelect(id) {
    setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function selectAll() {
    if (selected.length === rows.length) setSelected([]);
    else setSelected(rows.map(r => r.id));
  }

  function selectFirstFive() {
    const firstFive = rows.slice(0, 5).map(r => r.id);
    const allSelected = firstFive.every(id => selected.includes(id));
    if (allSelected) setSelected(selected.filter(id => !firstFive.includes(id)));
    else setSelected([...new Set([...selected, ...firstFive])]);
  }

  async function handleSendEmails() {
    if (!selected || selected.length === 0) {
      toast({ title: 'No selection', description: 'Select at least one row', status: 'warning' });
      return;
    }

    try {
      setSending(true);
      setProgress({ sent: 0, total: selected.length, results: [] });
      await nightoutService.sendEmails(selected);
      toast({ title: 'Queued', description: `Queued ${selected.length} emails for sending`, status: 'info' });
    } catch (err) {
      toast({ title: 'Failed to enqueue', description: err.message || String(err), status: 'error' });
      setSending(false);
    }
  }

  return (
    <Box p={6}>
      <HStack mb={4} spacing={3}>
        <Input placeholder="Search by name / cvue / batch / email" value={search} onChange={e => setSearch(e.target.value)} maxW="420px" />
        <Select placeholder="Filter by Batch" value={batchFilter} onChange={e => setBatchFilter(e.target.value)} maxW="220px">
          <option value=''>All</option>
          {batches.map(b => <option key={b} value={b}>{b}</option>)}
        </Select>
        <Select placeholder="Filter by Gender" value={genderFilter} onChange={e => setGenderFilter(e.target.value)} maxW="160px">
          <option value=''>All</option>
          <option value='Male'>Male</option>
          <option value='Female'>Female</option>
        </Select>
        <Button onClick={() => { setPage(1); fetchPage(); }}>Search</Button>
        <Button onClick={selectAll}>All</Button>
        <Button onClick={selectFirstFive}>First 5</Button>
        <Button colorScheme="green" onClick={handleSendEmails} isDisabled={selected.length === 0 || sending}>
          {sending ? `Sending (${progress.sent}/${progress.total})` : 'Send Email'}
        </Button>
      </HStack>

      <Box borderRadius="md" overflow="auto" boxShadow="sm">
        <Table variant="simple">
          <Thead bg="linear-gradient(135deg,#1e3a8a 0%,#3b82f6 100%)">
            <Tr>
              <Th><Checkbox isChecked={selected.length === rows.length && rows.length>0} onChange={selectAll} /></Th>
              <Th color="white">CVUE</Th>
              <Th color="white">Student</Th>
              <Th color="white">Batch</Th>
              <Th color="white">Departure</Th>
              <Th color="white">Return</Th>
              <Th color="white">Purpose</Th>
              <Th color="white">Last Punch</Th>
              <Th color="white">IN-OUT</Th>
            </Tr>
          </Thead>
          <Tbody>
            {loading ? (
              <Tr><Td colSpan={9}><Spinner mr={2} /> Loading...</Td></Tr>
            ) : rows.length === 0 ? (
              <Tr><Td colSpan={9}>No records</Td></Tr>
            ) : rows.map(r => (
              <Tr key={r.id} _hover={{ bg: 'gray.50' }}>
                <Td><Checkbox isChecked={selected.includes(r.id)} onChange={() => toggleSelect(r.id)} /></Td>
                <Td fontFamily="mono">{r.cvue || 'N/A'}</Td>
                <Td>
                  <VStack align="start" spacing={0}>
                    <Text fontWeight="semibold">{r.studentName || 'N/A'}</Text>
                    <HStack spacing={2}>
                      <Badge colorScheme="teal" variant="subtle">{r.inOut || 'N/A'}</Badge>
                      <Text fontSize="sm" color="gray.500">{r.gender || 'N/A'}</Text>
                      <Text fontSize="sm" color="gray.500">•</Text>
                      <Text fontSize="sm" color="gray.500">{r.rcEmail || ''}</Text>
                    </HStack>
                  </VStack>
                </Td>
                <Td>{r.batch || 'N/A'}</Td>
                <Td>{r.departureDate || 'N/A'}</Td>
                <Td>{r.returnDate || 'N/A'}</Td>
                <Td maxW="280px" whiteSpace="normal">{r.purposeOfTheVisit || '-'}</Td>
                <Td>{fmtDateShort(r.lastPunchDate)}</Td>
                <Td>{r.inOut || '-'}</Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Box>

      <Flex justify="space-between" align="center" mt={4}>
        <Button onClick={() => setPage(p => Math.max(1, p-1))} isDisabled={page === 1}>Prev</Button>
        <Text>Page {page} / {totalPages}</Text>
        <Button onClick={() => setPage(p => Math.min(totalPages, p+1))} isDisabled={page === totalPages}>Next</Button>
      </Flex>

      {/* Progress modal */}
      <Modal isOpen={sending} onClose={() => {}}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Sending emails</ModalHeader>
          <ModalBody>
            <Text mb={2}>Sent: {progress.sent} / {progress.total}</Text>
            <Box maxH="200px" overflowY="auto">
              {progress.results.slice(-20).reverse().map((r, i) => (
                <Text key={i} fontSize="sm">{r.id} — {r.success ? 'OK' : `ERR: ${r.error}`}</Text>
              ))}
            </Box>
          </ModalBody>
          <ModalFooter>
            <Button onClick={() => setSending(false)} disabled={progress.sent < progress.total}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default NightoutTable;
