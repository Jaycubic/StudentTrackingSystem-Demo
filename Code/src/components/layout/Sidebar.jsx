/* eslint-disable react/prop-types */

import { NavLink, useNavigate } from 'react-router-dom'

import {
  Box,
  VStack,
  Flex,
  Text,
  Icon,
  Image,
  Divider,
  useColorModeValue,
  Drawer,
  DrawerContent,
  DrawerOverlay,
  DrawerCloseButton,
  IconButton,
  useDisclosure,
  Tooltip,
} from '@chakra-ui/react'

import {
  HomeIcon,
  UserGroupIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ArrowLeftOnRectangleIcon,
  CalendarIcon,
  Bars3Icon,
  BuildingOfficeIcon,
  UserIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  AcademicCapIcon,
  MapPinIcon,
  UsersIcon,
  IdentificationIcon,
  QueueListIcon,
  ClipboardDocumentIcon,
} from '@heroicons/react/24/outline'

import { authService } from '../../services/authService'

import { useState } from 'react'

import Logo from '../../assets/img/FLAME.png' // Import the logo

function Sidebar() {
  const navigate = useNavigate()
  const user = authService.getCurrentUser()
  const { isOpen, onOpen, onClose } = useDisclosure()
  const [isCollapsed, setIsCollapsed] = useState(false)

  // Gradient palettes
  const bgGradient = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
    'linear(to-b, purple.700, pink.500)'
  )
  const borderColor = useColorModeValue('blue.800', 'pink.600')
  const activeItemBg = useColorModeValue(
    'linear(to-r, blue.500, blue.400)',
    'linear(to-r, purple.600, pink.400)'
  )
  const hoverBg = useColorModeValue(
    'linear(to-r, blue.300, blue.200)',
    'linear(to-r, purple.500, pink.300)'
  )
  const secondaryTextColor = useColorModeValue('gray.100', 'gray.400')

  const allNavigation = [
    { name: 'Dashboard', href: '/', icon: HomeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentInfo', href: '/roles', icon: AcademicCapIcon, roles: ['admin', 'RC', 'Council', 'user', 'AdminLite'] },
    { name: 'Student Housing', href: '/departments', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Parent Info', href: '/parentsinfo', icon: UsersIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'Tracking Info', href: '/trackinginfo', icon: MapPinIcon, roles: ['admin', 'RC', 'user', 'Council', 'AdminLite'] },
    { name: 'StudentStatus', href: '/studentStatus', icon: BuildingOfficeIcon, roles: ['admin', 'RC', 'user', 'AdminLite'] },
    { name: 'Declaration Form', href: '/declaration-form', icon: UserGroupIcon, roles: ['admin', 'Council'] },
    { name: 'IDcard generation', href: '/analytics', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Queue Management', href: '/calendar', icon: QueueListIcon, roles: ['admin', 'AdminLite'] },
    { name: 'Users', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
    { name: 'Queue Dashboard', href: '/queue-dashboard', icon: ChartBarIcon, roles: ['user'] },
    { name: 'Queue Grabber', href: '/queue-grabber', icon: QueueListIcon, roles: ['user'] },
    { name: 'Report Day', href: '/report-day', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
    { name: 'Report Day Dashboard', href: '/report-day-dashboard', icon: ChartBarIcon, roles: ['admin', 'AdminLite', 'user'] },
    { name: 'Documentation & License', href: '/profile', icon: QueueListIcon, roles: ['admin', 'RC', 'user', 'AdminLite', 'Council'] },
  ]

  const mainNavigation = allNavigation.filter(item => item.roles.includes(user?.role))

  const secondaryNavigation = [
    { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
    { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, onClick: () => { authService.logout(); navigate('/login') }, roles: ['admin', 'RC', 'user'] },
  ].filter(item => item.roles.includes(user?.role))

  const SidebarContent = ({ onClose: onDrawerClose = () => {} }) => (
    <Box
      bgGradient={bgGradient}
      color="white"
      h="full"
      py="5"
      position="relative"
      transition="all 0.3s ease-in-out"
      w={isCollapsed ? '20' : '80'}
    >
      {/* Collapse Toggle */}
      <IconButton
        icon={isCollapsed ? <ChevronRightIcon className="h-5 w-5" /> : <ChevronLeftIcon className="h-5 w-5" />}
        position="absolute"
        right="-5"
        top="50%"
        transform="translateY(-50%)"
        size="md"
        rounded="full"
        border="1px solid"
        borderColor={borderColor}
        display={{ base: 'none', md: 'flex' }}
        onClick={() => setIsCollapsed(!isCollapsed)}
        aria-label={isCollapsed ? "Expand" : "Collapse"}
        zIndex="10"
        transition="all 0.2s ease-in-out"
        _hover={{ transform: "translateY(-50%) scale(1.1)", boxShadow: "lg" }}
      />

      <Flex direction="column" h="full">
        {/* Logo and Text */}
        <Flex align="center" px={isCollapsed ? "2" : "6"} mb="8" overflow="hidden" transition="all 0.3s ease-in-out">
          <Image
            boxSize={isCollapsed ? "40px" : "60px"}
            src={Logo}
            alt="FLAME Logo"
            fallbackSrc="https://via.placeholder.com/36"
            bg="white"
            borderRadius="md"
            objectFit="contain"
            transition="transform 0.3s ease-in-out"
            _hover={{ transform: "scale(1.05)" }}
          />
          {!isCollapsed && (
            <Box ml="4">
              <Text fontSize="lg" fontWeight="bold" letterSpacing="tight"></Text>
            </Box>
          )}
        </Flex>

        {/* Navigation */}
        <VStack spacing="2" align='stretch' flex="1">
          {!isCollapsed && <Text px="6" fontSize="xs" color={secondaryTextColor} textTransform="uppercase" letterSpacing="wider" mb="2">Main Menu</Text>}
          <Box
            flex="1"
            overflowY="auto"
            sx={{
              '&::-webkit-scrollbar': {
                width: '8px',
              },
              '&::-webkit-scrollbar-track': {
                background: 'transparent',
              },
              '&::-webkit-scrollbar-thumb': {
                background: useColorModeValue('blue.500', 'purple.500'),
                borderRadius: 'full',
              },
              '&::-webkit-scrollbar-thumb:hover': {
                background: useColorModeValue('blue.600', 'purple.600'),
              },
            }}
          >
            {mainNavigation.map(item => (
              <NavItem key={item.name} item={item} onClose={onDrawerClose} activeItemBg={activeItemBg} hoverBg={hoverBg} isCollapsed={isCollapsed} />
            ))}
          </Box>
          <Box>
            <Divider my="4" borderColor={borderColor} opacity="0.3" display={{ base: 'none', md: 'block' }} />
            {!isCollapsed && <Text px="6" fontSize="xs" color={secondaryTextColor} textTransform="uppercase" letterSpacing="wider" mb="2">System</Text>}
            {secondaryNavigation.map(item => (
              <NavItem key={item.name} item={item} isSecondary onClose={onDrawerClose} activeItemBg={activeItemBg} hoverBg={hoverBg} isCollapsed={isCollapsed} />
            ))}
          </Box>
        </VStack>
      </Flex>
    </Box>
  )

  const NavItem = ({ item, isSecondary = false, onClose, activeItemBg, hoverBg, isCollapsed }) => {
    const isMobile = window.innerWidth < 768;

    const Content = (
      <Tooltip label={isCollapsed ? item.name : ''} placement="right">
        <Flex
          align="center"
          px="4"
          py="3"
          m={isCollapsed ? '3' : '0'}
          rounded="xl"
          transition="all 0.3s ease-in-out"
          _hover={{ bgGradient: hoverBg }}
          opacity={isSecondary ? 0.8 : 1}
        >
          <Icon as={item.icon} boxSize="5" color="white" />
          {!isCollapsed && <Text ml="3" fontSize="sm" fontWeight="medium" color="white">{item.name}</Text>}
        </Flex>
      </Tooltip>
    );

    if (item.onClick) {
      return (
        <Box as="button" w="full" onClick={() => { item.onClick(); onClose?.(); }} className="transition">
          {Content}
        </Box>
      )
    }

    if (isMobile) {
      return (
        <Box as="a" href={item.href} w="full" onClick={() => onClose?.()} className="transition">
          {Content}
        </Box>
      )
    }

    return (
      <NavLink to={item.href} className="w-full transition" onClick={() => onClose?.()}>
        {({ isActive }) => (
          <Box
            bg={isActive ? activeItemBg : 'transparent'}
            position="relative"
            _before={isActive ? {
              content: '""',
              position: 'absolute',
              left: '0',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '4px',
              height: '70%',
              bg: 'white',
              borderRadius: 'full',
            } : {}}
          >
            {Content}
          </Box>
        )}
      </NavLink>
    )
  }

  const MobileMenuButton = () => (
    <IconButton
      display={{ base: 'flex', md: 'none' }}
      onClick={onOpen}
      variant="ghost"
      position="fixed"
      top="4"
      left="4"
      zIndex={10}
      icon={<Bars3Icon className="h-6 w-6" />}
      aria-label="Open menu"
      color="white"
      _hover={{ bgGradient: hoverBg }}
    />
  )

  return (
    <>
      <MobileMenuButton />
      <Box as="aside" transition="all 0.3s" w={isCollapsed ? '20' : '80'} display={{ base: 'none', md: 'block' }}>
        <SidebarContent />
      </Box>
      <Box display={{ base: 'block', md: 'none' }}>
        <Drawer isOpen={isOpen} placement="top" onClose={onClose}>
          <DrawerOverlay />
          <DrawerContent bgGradient={bgGradient} w="100vw">
            <DrawerCloseButton color="white" />
            <SidebarContent onClose={onClose} />
          </DrawerContent>
        </Drawer>
      </Box>
    </>
  )
}

export default Sidebar
